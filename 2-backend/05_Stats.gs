/**
 * =============================================================================
 * 05_Stats.gs · 仪表盘统计
 * -----------------------------------------------------------------------------
 * 契约对应：3.10 getDashboardStats
 * data：{totals, byClass, byGrade, byCategory, byEvent}
 *
 * 统计口径（v1.1，与 4-local-demo/server.js 完全一致）：
 *  - totals.events        = Events 表全部行数（含已取消）
 *  - totals.activeEvents  = Status=Active 的活动数
 *  - totals.startedEvents = Status=Active 且 EventStart <= now 的活动数（契约 7.7）
 *  - totals.pendingEvents = activeEvents - startedEvents（未开始数）
 *  - totals.registrations = Registrations 表全部行数（含 Cancelled）
 *  - totals.confirmed     = Status=Confirmed 的报名数（全部活动）
 *  - totals.attended      = Status=Confirmed 且 Attended=Yes 的人数（全部活动）
 *  - attendanceRate       = 只算「已开始的 Active 活动」的 Confirmed：attended / confirmed * 100，
 *                           保留 1 位小数；分母 0 → 0（契约 7.7）
 *  - totals.attendance    = v1.2 契约 8.3 的「已開始活動出席情況」物件：
 *                           {scope:'started', eventCount, eventNames, confirmed, attended,
 *                            absent, rate}（只計 Status=Active 且 EventStart<=now 的 Confirmed）
 *  - byClass              = 按学生班级统计「参与人次」（非 Cancelled 报名数）
 *  - byCategory           = 该分类活动数 count + 该分类非 Cancelled 报名数 registrations
 *  - byEvent              = 每个活动的 confirmed / waitlist / attended，
 *                           并加 started / isMandatory / attendanceRate（未开始 → null）
 * =============================================================================
 */

function getDashboardStats_(params) {
  /* v1.8：統計屬教師／管理員功能，後端補上權限檢查（v1.7 前只靠前端擋） */
  requireOperator_(params.userID, ['Teacher', 'Admin'], '未授權的操作（只限老師或管理員）');

  var users = readUsers_();
  var events = readEvents_();
  var registrations = readRegistrations_();
  var now = nowString_();

  /* ---------------- totals ---------------- */
  var activeEvents = 0;
  var startedEvents = 0;
  var startedEventNames = [];
  for (var i = 0; i < events.length; i++) {
    if (events[i].status === 'Active') {
      activeEvents++;
      if (events[i].eventStart <= now) {
        startedEvents++;
        startedEventNames.push(events[i].name);
      }
    }
  }
  var pendingEvents = activeEvents - startedEvents;

  var confirmed = 0;
  var attended = 0;
  var startedConfirmed = 0;
  var startedAttended = 0;
  for (var r = 0; r < registrations.length; r++) {
    var reg = registrations[r];
    if (reg.status !== 'Confirmed') continue;
    confirmed++;
    var isAttended = (reg.attended === 'Yes');
    if (isAttended) attended++;

    // 分母只算已开始的 Active 活动（契约 7.7）
    var regEvent = getEventById_(events, reg.eventID);
    if (regEvent && regEvent.status === 'Active' && regEvent.eventStart <= now) {
      startedConfirmed++;
      if (isAttended) startedAttended++;
    }
  }

  var studentCount = 0;
  for (var u = 0; u < users.length; u++) {
    if (users[u].role === 'Student') studentCount++;
  }

  var attendanceRate = 0;
  if (startedConfirmed > 0) {
    attendanceRate = Math.round((startedAttended / startedConfirmed) * 1000) / 10;
  }

  var totals = {
    events: events.length,
    activeEvents: activeEvents,
    startedEvents: startedEvents,
    pendingEvents: pendingEvents,
    registrations: registrations.length,
    confirmed: confirmed,
    attended: attended,
    attendanceRate: attendanceRate,
    users: users.length,
    students: studentCount,
    // 契约 8.3：只計「已開始的 Active 活動」的 Confirmed，供前端出席情況圓餅圖
    attendance: {
      scope: 'started',
      eventCount: startedEvents,
      eventNames: startedEventNames,
      confirmed: startedConfirmed,
      attended: startedAttended,
      absent: startedConfirmed - startedAttended,
      rate: attendanceRate
    }
  };

  /* ---------------- byClass ---------------- */
  var classMap = {};
  var classKeys = [];
  for (var c = 0; c < registrations.length; c++) {
    var creg = registrations[c];
    if (creg.status === 'Cancelled') continue;
    var cu = getUser_(users, creg.userID);
    if (!cu || cu.role !== 'Student' || !cu.class) continue;
    if (!classMap[cu.class]) {
      classMap[cu.class] = 0;
      classKeys.push(cu.class);
    }
    classMap[cu.class]++;
  }
  classKeys.sort();
  var byClass = [];
  for (var ck = 0; ck < classKeys.length; ck++) {
    byClass.push({ 'class': classKeys[ck], count: classMap[classKeys[ck]] });
  }

  /* ---------------- byGrade（v1.15：各級別參與人數／出席率） ---------------- */
  var gradeOrder = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'];
  var gradeMap = {};
  for (var gu = 0; gu < users.length; gu++) {
    var gUser = users[gu];
    if (gUser.role !== 'Student' || !gUser.grade) continue;
    if (!gradeMap[gUser.grade]) {
      gradeMap[gUser.grade] = {
        students: 0, participants: {}, confirmed: 0, attended: 0,
        startedConfirmed: 0, startedAttended: 0
      };
    }
    gradeMap[gUser.grade].students++;
  }
  for (var gr = 0; gr < registrations.length; gr++) {
    var gReg = registrations[gr];
    if (gReg.status !== 'Confirmed') continue;
    var gStu = getUser_(users, gReg.userID);
    if (!gStu || gStu.role !== 'Student' || !gStu.grade) continue;
    var gEntry = gradeMap[gStu.grade];
    if (!gEntry) continue;
    gEntry.confirmed++;
    gEntry.participants[gReg.userID] = true;
    var gEvent = getEventById_(events, gReg.eventID);
    var gStarted = !!(gEvent && gEvent.status === 'Active' && gEvent.eventStart <= now);
    if (gReg.attended === 'Yes') gEntry.attended++;
    if (gStarted) {
      gEntry.startedConfirmed++;
      if (gReg.attended === 'Yes') gEntry.startedAttended++;
    }
  }
  var gradeKeys = [];
  for (var gok = 0; gok < gradeOrder.length; gok++) {
    if (gradeMap[gradeOrder[gok]] || gradeOrder[gok]) gradeKeys.push(gradeOrder[gok]);
  }
  for (var gkey in gradeMap) {
    if (gradeOrder.indexOf(gkey) < 0) gradeKeys.push(gkey);
  }
  var byGrade = [];
  for (var gki = 0; gki < gradeKeys.length; gki++) {
    var gk = gradeKeys[gki];
    var gm = gradeMap[gk] || {
      students: 0, participants: {}, confirmed: 0, attended: 0,
      startedConfirmed: 0, startedAttended: 0
    };
    var gPart = 0;
    for (var gp in gm.participants) gPart++;
    byGrade.push({
      grade: gk,
      students: gm.students,
      participants: gPart,
      registrations: gm.confirmed,
      attended: gm.attended,
      startedConfirmed: gm.startedConfirmed,
      participationRate: gm.students > 0 ? Math.round((gPart / gm.students) * 1000) / 10 : 0,
      attendanceRate: gm.startedConfirmed > 0
        ? Math.round((gm.startedAttended / gm.startedConfirmed) * 1000) / 10
        : 0
    });
  }

  /* ---------------- byCategory ---------------- */
  var catMap = {};
  var catKeys = [];
  for (var e = 0; e < events.length; e++) {
    var cat = events[e].category || '其他';
    if (!catMap[cat]) {
      catMap[cat] = { count: 0, registrations: 0 };
      catKeys.push(cat);
    }
    catMap[cat].count++;
  }
  for (var cr = 0; cr < registrations.length; cr++) {
    var catReg = registrations[cr];
    if (catReg.status === 'Cancelled') continue;
    var catEvent = getEventById_(events, catReg.eventID);
    if (!catEvent) continue;
    var catName = catEvent.category || '其他';
    if (!catMap[catName]) {
      catMap[catName] = { count: 0, registrations: 0 };
      catKeys.push(catName);
    }
    catMap[catName].registrations++;
  }
  var byCategory = [];
  for (var ck2 = 0; ck2 < catKeys.length; ck2++) {
    byCategory.push({
      category: catKeys[ck2],
      count: catMap[catKeys[ck2]].count,
      registrations: catMap[catKeys[ck2]].registrations
    });
  }
  // count 降序，同 count 按分类名（与 mock server 一致）
  byCategory.sort(function (a, b) {
    if (a.count !== b.count) return b.count - a.count;
    return a.category < b.category ? -1 : 1;
  });

  /* ---------------- byEvent ---------------- */
  events.sort(function (a, b) {
    if (a.eventStart !== b.eventStart) return a.eventStart < b.eventStart ? -1 : 1;
    return a.eventID < b.eventID ? -1 : 1;
  });
  var byEvent = [];
  for (var ev = 0; ev < events.length; ev++) {
    var event = events[ev];
    var confirmedCount = countStatus_(registrations, event.eventID, 'Confirmed');
    var waitlistCount = countStatus_(registrations, event.eventID, 'Waitlist');
    var attendedCount = countAttended_(registrations, event.eventID);
    var isStarted = now >= event.eventStart;
    var eventRate = null;
    if (isStarted) {
      eventRate = confirmedCount > 0
        ? Math.round((attendedCount / confirmedCount) * 1000) / 10
        : 0;
    }
    byEvent.push({
      eventID: event.eventID,
      name: event.name,
      confirmed: confirmedCount,
      waitlist: waitlistCount,
      attended: attendedCount,
      started: isStarted,
      isMandatory: !!event.isMandatory,
      attendanceRate: eventRate
    });
  }

  return okEnvelope_({
    totals: totals,
    byClass: byClass,
    byGrade: byGrade,
    byCategory: byCategory,
    byEvent: byEvent
  });
}

/** 某活动「Confirmed 且 Attended=Yes」人数 */
function countAttended_(registrations, eventID) {
  var n = 0;
  for (var i = 0; i < registrations.length; i++) {
    if (registrations[i].eventID === eventID &&
        registrations[i].status === 'Confirmed' &&
        registrations[i].attended === 'Yes') {
      n++;
    }
  }
  return n;
}

/* =============================================================================
 * 05_Stats.gs（續）— v1.8 exportReport_：匯出 CSV（出席名單／活動統計）
 * 請求：?action=exportReport&userID=U001&type=participants&eventID=20261020a
 *       ?action=exportReport&userID=U001&type=events
 * data：{filename, mime, rows, bytes, csv, generatedAt}
 * ============================================================================= */

function csvCell_(v) {
  var s = v === null || v === undefined ? '' : String(v);
  if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function toCsv_(rows) {
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var cells = [];
    for (var j = 0; j < rows[i].length; j++) cells.push(csvCell_(rows[i][j]));
    out.push(cells.join(','));
  }
  return out.join('\r\n');
}

function exportReport_(params) {
  var operator = requireOperator_(params.userID, ['Teacher', 'Admin'], '未授權的操作（只限老師或管理員）');
  var type = (trimParam_(params, 'type') || 'participants').toLowerCase();
  var now = nowString_();
  var stamp = now.substring(0, 10).replace(/-/g, '');
  var rows = [];
  var filename = '';

  if (type === 'participants') {
    var eventID = trimParam_(params, 'eventID');
    if (!eventID) apiFail_('INVALID_PARAM', '缺少參數：eventID');
    var events = readEvents_();
    var ev = getEventById_(events, eventID);
    if (!ev) apiFail_('NOT_FOUND', '活動不存在');
    if (operator.role !== 'Admin' && ev.hostID !== operator.userID) {
      apiFail_('NOT_AUTHORIZED', '只能匯出自己負責的活動');
    }

    var users = readUsers_();
    var regs = readRegistrations_();
    var list = [];
    for (var i = 0; i < regs.length; i++) {
      if (regs[i].eventID === ev.eventID && regs[i].status !== 'Cancelled') list.push(regs[i]);
    }
    list.sort(function (a, b) { return a.regTime < b.regTime ? -1 : a.regTime > b.regTime ? 1 : 0; });

    rows.push(['學號', '姓名', '班別', '年級', '狀態', '出席狀態', '報名時間']);
    for (var k = 0; k < list.length; k++) {
      var r = list[k];
      var u = getUser_(users, r.userID) || {};
      rows.push([r.userID, u.name || '', u.class || '', u.grade || '',
        r.status === 'Waitlist' ? '候補' : '確認',
        r.attended === 'Yes' ? '已出席' : '未出席', r.regTime || '']);
    }
    if (list.length === 0) rows.push(['（沒有報名者）', '', '', '', '', '', '']);
    filename = ev.eventID + '_出席名單_' + stamp + '.csv';
  } else if (type === 'events') {
    var allEvents = readEvents_();
    var allRegs = readRegistrations_();
    rows.push(['活動編號', '名稱', '類別', '地點', '活動開始', '活動結束', '名額', '已確認', '候補', '已出席', '出席率']);
    for (var m = 0; m < allEvents.length; m++) {
      var e = allEvents[m];
      if (e.status !== 'Active') continue;
      var conf = 0, wait = 0, att = 0;
      for (var n = 0; n < allRegs.length; n++) {
        var rr = allRegs[n];
        if (rr.eventID !== e.eventID || rr.status === 'Cancelled') continue;
        if (rr.status === 'Waitlist') { wait++; continue; }
        conf++;
        if (rr.attended === 'Yes') att++;
      }
      var rate = conf > 0 ? Math.round(att / conf * 1000) / 10 : null;
      rows.push([e.eventID, e.name, e.category, e.location, e.eventStart, e.eventEnd,
        e.maxQuota > 0 ? e.maxQuota : '不限', conf, wait, att, rate === null ? '—' : rate + '%']);
    }
    filename = '活動統計_' + stamp + '.csv';
  } else {
    apiFail_('INVALID_PARAM', 'type 只接受 participants 或 events');
  }

  var csv = toCsv_(rows);
  return okEnvelope_({
    filename: filename,
    mime: 'text/csv;charset=utf-8',
    rows: Math.max(0, rows.length - 1),
    bytes: csv.length,
    csv: csv,
    generatedAt: now
  });
}
