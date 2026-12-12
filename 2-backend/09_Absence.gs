/**
 * =============================================================================
 * 09_Absence.gs — 未出席管理（v1.14）
 * =============================================================================
 * 目的：活動結束後，找出「已確認但沒有出席」的學生，並做三件事：
 *   1. 通知：對學生（Email）與家長（Email + SMS）發送雙重通知；
 *      本作業環境沒有真實 Email/SMS 服務，因此「模擬發送」並寫入 NotificationLog。
 *   2. 跟進：老師／管理員可以把每筆標記為 已通知／請假／豁免／待跟進，並寫備註。
 *   3. 稽核：每次通知都寫一筆 NotificationLog（誰、哪場、哪個對象、哪個渠道、何時）。
 *
 * 行動（action）：
 *   getAbsenceList      GET  老師/管理員  列出已結束活動的未出席名單（可指定 eventID）
 *   notifyAbsentees     POST 老師/管理員  對未出席者發送 學生Email + 家長Email/SMS 通知
 *   setAbsenceFollowUp  POST 老師/管理員  更新單一學生的跟進狀態與備註
 *
 * 契約：3-docs/05_API契约与数据字典.md 第 18 節（v1.14）
 * =============================================================================
 */

/** 未出席跟進狀態（白名單） */
var ABSENCE_STATUSES = ['待跟進', '已通知', '請假', '豁免'];

function absenceStatus_(v) {
  var s = String(v === null || v === undefined ? '' : v).trim();
  return contains_(ABSENCE_STATUSES, s) ? s : '待跟進';
}

function maskPhoneLocal_(phone) {
  var digits = String(phone || '').replace(/\D/g, '');
  return digits.length < 4 ? '****' : '****' + digits.substring(digits.length - 4);
}

/** 讀 Parents 工作表 → { userID: {parentName,email,phone} }（無表時回 {}） */
function readParentsMap_() {
  var list = [];
  try { list = readParents_(); } catch (e) { list = []; }
  var map = {};
  for (var i = 0; i < list.length; i++) map[list[i].userID] = list[i];
  return map;
}

/** 已結束的活動（EventEnd <= now、Status=Active） */
function endedEvents_(events, now) {
  var out = [];
  var t = now || nowString_();
  for (var i = 0; i < events.length; i++) {
    var e = events[i];
    if (e.status !== 'Active') continue;
    if (!e.eventEnd) continue;
    if (e.eventEnd > t) continue;
    out.push(e);
  }
  return out;
}

/** 活動的未出席名單（Confirmed 且 Attended != Yes）；可排除指定狀態 */
function absentRegistrations_(registrations, eventID, excludeStatuses) {
  var out = [];
  var ex = excludeStatuses || [];
  for (var i = 0; i < registrations.length; i++) {
    var r = registrations[i];
    if (r.eventID !== eventID) continue;
    if (r.status !== 'Confirmed') continue;
    if (String(r.attended).toUpperCase() === 'YES') continue;
    if (contains_(ex, absenceStatus_(r.followUp))) continue;
    out.push(r);
  }
  out.sort(function (a, b) { return a.regTime < b.regTime ? -1 : a.regTime > b.regTime ? 1 : 0; });
  return out;
}

/** 組一筆未出席紀錄（給前端） */
function buildAbsentee_(reg, user, parent, logMap) {
  var u = user || {};
  var p = parent || {};
  var logs = logMap[reg.userID] || [];
  return {
    userID: reg.userID,
    name: u.name || '',
    class: u.class || '',
    grade: u.grade || '',
    email: u.email || '',
    parentName: p.parentName || '（未登記）',
    parentEmail: p.email || '',
    parentPhone: p.phone ? maskPhoneLocal_(p.phone) : '',
    regTime: reg.regTime,
    followUp: absenceStatus_(reg.followUp),
    note: reg.followUpNote || '',
    notifiedAt: reg.notifiedAt || '',
    notified: logs.length > 0,
    log: logs
  };
}

/**
 * 列出未出席名單。
 * @param {Object} params userID（必）、eventID（選）
 * data:
 *   { events:[{eventID,name,eventEnd,absent,notified,pending}],
 *     event:{...}|null, absentees:[], summary:{confirmed,attended,absent,notified,pending,excused},
 *     log:[] }
 */
function getAbsenceList_(params) {
  var operator = requireOperator_(params.userID, ['Teacher', 'Admin'], '未授權的操作（只限老師或管理員）');
  var users = readUsers_();
  var events = readEvents_();
  var regs = readRegistrations_();
  var parents = readParentsMap_();
  var now = nowString_();

  var ended = endedEvents_(events, now);
  // 老師只看自己負責的活動
  var mine = [];
  for (var i = 0; i < ended.length; i++) {
    if (operator.role === 'Admin' || ended[i].hostID === operator.userID) mine.push(ended[i]);
  }

  // 每場的未出席數
  var eventsOut = [];
  for (var j = 0; j < mine.length; j++) {
    var ev = mine[j];
    var absent = absentRegistrations_(regs, ev.eventID);
    var notified = 0;
    for (var k = 0; k < absent.length; k++) {
      if (absenceStatus_(absent[k].followUp) === '已通知') notified++;
    }
    eventsOut.push({
      eventID: ev.eventID, name: ev.name, eventStart: ev.eventStart, eventEnd: ev.eventEnd,
      hostID: ev.hostID, absent: absent.length, notified: notified, pending: absent.length - notified
    });
  }

  var eventID = trimParam_(params, 'eventID');
  if (!eventID) {
    return okEnvelope_({ events: eventsOut, event: null, absentees: [], summary: null, log: [] });
  }

  var ev2 = getEventById_(events, eventID);
  if (!ev2) apiFail_('NOT_FOUND', '活動不存在');
  if (operator.role !== 'Admin' && ev2.hostID !== operator.userID) {
    apiFail_('NOT_AUTHORIZED', '只能查看自己負責的活動');
  }
  if (ev2.eventEnd > now) apiFail_('EVENT_NOT_ENDED', '活動尚未結束，不需要處理未出席');

  var absentRegs = absentRegistrations_(regs, ev2.eventID);
  var allRegs = [];
  for (var m = 0; m < regs.length; m++) {
    if (regs[m].eventID === ev2.eventID && regs[m].status === 'Confirmed') allRegs.push(regs[m]);
  }
  var allLogs = readSheetObjects_('NotificationLog');
  var logByUser = {};
  var logOut = [];
  for (var n = 0; n < allLogs.length; n++) {
    var lo = allLogs[n];
    var rec = {
      logID: cellText_(lo.LogID), eventID: cellText_(lo.EventID), userID: cellText_(lo.UserID),
      target: cellText_(lo.Target), channel: cellText_(lo.Channel),
      sentAt: cellText_(lo.SentAt), status: cellText_(lo.Status), note: cellText_(lo.Note)
    };
    if (rec.eventID !== ev2.eventID) continue;
    logOut.push(rec);
    if (!logByUser[rec.userID]) logByUser[rec.userID] = [];
    logByUser[rec.userID].push(rec);
  }

  var absentees = [];
  var summary = { confirmed: allRegs.length, attended: 0, absent: absentRegs.length, notified: 0, pending: 0, excused: 0 };
  for (var a = 0; a < allRegs.length; a++) {
    if (String(allRegs[a].attended).toUpperCase() === 'YES') summary.attended++;
  }
  for (var b = 0; b < absentRegs.length; b++) {
    var r = absentRegs[b];
    var u = getUser_(users, r.userID);
    absentees.push(buildAbsentee_(r, u, parents[r.userID], logByUser));
    var st = absenceStatus_(r.followUp);
    if (st === '已通知') summary.notified++;
    else if (st === '請假' || st === '豁免') summary.excused++;
    else summary.pending++;
  }

  return okEnvelope_({
    events: eventsOut,
    event: {
      eventID: ev2.eventID, name: ev2.name, eventStart: ev2.eventStart, eventEnd: ev2.eventEnd,
      location: ev2.location, hostID: ev2.hostID
    },
    absentees: absentees,
    summary: summary,
    log: logOut
  });
}

/** 產生等價 SQL（給報告引用） */
function absenceSqlPreview_(eventID) {
  return {
    dialect: 'T-SQL',
    statements: [
      "EXEC sp_get_absentees @EventID = '" + eventID + "';",
      "-- 正式環境：SELECT r.UserID, s.Name, s.Class, p.ParentEmail, p.ParentPhone",
      "--            FROM Registrations r JOIN Students s ON s.StudentID = r.UserID",
      "--            JOIN Parents p ON p.StudentID = r.UserID",
      "--            WHERE r.EventID = @EventID AND r.Status = 'Confirmed' AND r.Attended = 0;",
      "EXEC sp_send_absence_notice @EventID = '" + eventID + "', @Channel = 'both';",
      "INSERT INTO NotificationLog (EventID, UserID, Target, Channel, SentAt, Status) VALUES (...);"
    ],
    note: '本示範以 NotificationLog 工作表模擬寄送紀錄，不會真的發 Email／SMS。'
  };
}

/**
 * 通知未出席者：學生 Email + 家長 Email + 家長 SMS（雙重通知）。
 * @param {Object} params userID、eventID（必）、channel（email|sms|both，預設 both）
 * data: { event, notifiedCount, deliveries, skipped, log, sql }
 */
/**
 * 實際「寄送」未出席通知：學生 Email + 家長 Email + 家長 SMS。
 * 只寫入 NotificationLog 並把 Registrations 標記為「已通知」，不真的發信（示範環境）。
 * @param {Object} ev 活動
 * @param {Object[]} absentRegs 未出席的報名列
 * @param {string} channel email|sms|both
 * @return {{deliveries:Array, skipped:Array, notifiedUsers:number}}
 */
function deliverAbsenceNotices_(ev, absentRegs, channel) {
  var users = readUsers_();
  var parents = readParentsMap_();
  var now = nowString_();
  var deliveries = [];
  var skipped = [];
  var notifiedUsers = 0;
  var logSeq = 0;
  var logPrefix = 'N' + now.replace(/[-: ]/g, '');

  for (var i = 0; i < absentRegs.length; i++) {
    var reg = absentRegs[i];
    var u = getUser_(users, reg.userID) || {};
    var p = parents[reg.userID] || {};
    var mine = [];

    // 1) 學生 Email
    if (channel !== 'sms') {
      if (u.email) mine.push({ userID: reg.userID, target: 'Student', channel: 'Email', to: u.email, status: 'Sent', note: '模擬寄送' });
      else skipped.push({ userID: reg.userID, target: 'Student', channel: 'Email', reason: '學生未登記 Email' });
    }
    // 2) 家長 Email
    if (channel !== 'sms') {
      if (p.email) mine.push({ userID: reg.userID, target: 'Parent', channel: 'Email', to: p.email, status: 'Sent', note: '模擬寄送' });
      else skipped.push({ userID: reg.userID, target: 'Parent', channel: 'Email', reason: '家長未登記 Email' });
    }
    // 3) 家長 SMS（學生沒有手機號碼，SMS 一律發家長）
    if (channel !== 'email') {
      if (p.phone) mine.push({ userID: reg.userID, target: 'Parent', channel: 'SMS', to: maskPhoneLocal_(p.phone), status: 'Sent', note: '模擬寄送（SMS 網關）' });
      else skipped.push({ userID: reg.userID, target: 'Parent', channel: 'SMS', reason: '家長未登記電話' });
    }

    for (var d = 0; d < mine.length; d++) {
      logSeq++;
      appendSheetObject_('NotificationLog', {
        LogID: logPrefix + pad3_(logSeq), EventID: ev.eventID, UserID: reg.userID,
        Target: mine[d].target, Channel: mine[d].channel, SentAt: now,
        Status: mine[d].status, Note: mine[d].note
      });
      deliveries.push(mine[d]);
    }

    reg.followUp = '已通知';
    reg.notifiedAt = now;
    saveRegistrationRow_(reg);
    notifiedUsers++;
  }

  return { deliveries: deliveries, skipped: skipped, notifiedUsers: notifiedUsers };
}
function notifyAbsentees_(params) {
  var operator = requireOperator_(params.userID, ['Teacher', 'Admin'], '未授權的操作（只限老師或管理員）');
  var eventID = trimParam_(params, 'eventID');
  if (!eventID) apiFail_('INVALID_PARAM', '缺少參數：eventID');

  var events = readEvents_();
  var ev = getEventById_(events, eventID);
  if (!ev) apiFail_('NOT_FOUND', '活動不存在');
  if (operator.role !== 'Admin' && ev.hostID !== operator.userID) {
    apiFail_('NOT_AUTHORIZED', '只能通知自己負責的活動');
  }
  if (ev.eventEnd > nowString_()) apiFail_('EVENT_NOT_ENDED', '活動尚未結束，不需要發送未出席通知');

  var channel = (trimParam_(params, 'channel') || 'both').toLowerCase();
  if (!contains_(['email', 'sms', 'both'], channel)) {
    apiFail_('VALIDATION_ERROR', 'channel 只接受 email、sms 或 both');
  }

  var users = readUsers_();
  var regs = readRegistrations_();
  var parents = readParentsMap_();
  // v1.14：預設不重複通知「已通知」者；resend=true 可強制重寄
  var resend = boolParam_(params, 'resend');
  var exclude = resend ? ['請假', '豁免'] : ['已通知', '請假', '豁免'];
  var absent = absentRegistrations_(regs, ev.eventID, exclude);
  if (absent.length === 0) {
    apiFail_('NOTHING_TO_NOTIFY', resend
      ? '沒有需要通知的未出席者（已請假／已豁免者不列入）'
      : '沒有需要通知的未出席者（已請假／已豁免／已通知者不列入，如需重寄請加 resend=true）');
  }

  var sent = deliverAbsenceNotices_(ev, absent, channel);
  var deliveries = sent.deliveries;
  var skipped = sent.skipped;
  var notifiedUsers = sent.notifiedUsers;

  Logger.log('notifyAbsentees_：%s 未出席 %s 人，寄送 %s 筆、跳過 %s 筆',
    ev.eventID, notifiedUsers, deliveries.length, skipped.length);

  // 回傳本次活動的通知紀錄（給前端「通知記錄」表）
  var logRows = readSheetObjects_('NotificationLog');
  var logOut = [];
  for (var q = 0; q < logRows.length; q++) {
    if (cellText_(logRows[q].EventID) !== ev.eventID) continue;
    logOut.push({
      logID: cellText_(logRows[q].LogID), eventID: cellText_(logRows[q].EventID),
      userID: cellText_(logRows[q].UserID), target: cellText_(logRows[q].Target),
      channel: cellText_(logRows[q].Channel), sentAt: cellText_(logRows[q].SentAt),
      status: cellText_(logRows[q].Status), note: cellText_(logRows[q].Note)
    });
  }

  return okEnvelope_({
    event: { eventID: ev.eventID, name: ev.name },
    notifiedCount: notifiedUsers,
    deliveries: deliveries,
    skipped: skipped,
    log: logOut,
    sql: absenceSqlPreview_(eventID),
    note: '示範環境：Email／SMS 只寫入 NotificationLog，未實際寄出。'
  }, '已通知 ' + notifiedUsers + ' 位未出席學生（學生 Email ＋ 家長 Email／SMS）');
}

/**
 * 更新跟進狀態。
 * @param {Object} params userID、eventID、targetUserID、status（白名單）、note（選）
 */
function setAbsenceFollowUp_(params) {
  var operator = requireOperator_(params.userID, ['Teacher', 'Admin'], '未授權的操作（只限老師或管理員）');
  var eventID = trimParam_(params, 'eventID');
  var targetUserID = trimParam_(params, 'targetUserID').toUpperCase();
  var status = trimParam_(params, 'status');
  var note = trimParam_(params, 'note');

  if (!eventID || !targetUserID) apiFail_('INVALID_PARAM', '缺少參數：eventID／targetUserID');
  if (!contains_(ABSENCE_STATUSES, status)) {
    apiFail_('VALIDATION_ERROR', 'status 只接受：' + ABSENCE_STATUSES.join('、'));
  }

  var events = readEvents_();
  var ev = getEventById_(events, eventID);
  if (!ev) apiFail_('NOT_FOUND', '活動不存在');
  if (operator.role !== 'Admin' && ev.hostID !== operator.userID) {
    apiFail_('NOT_AUTHORIZED', '只能處理自己負責的活動');
  }

  var regs = readRegistrations_();
  for (var i = 0; i < regs.length; i++) {
    var r = regs[i];
    if (r.eventID !== eventID) continue;
    if (String(r.userID).toUpperCase() !== targetUserID) continue;
    if (r.status !== 'Confirmed') continue;
    if (String(r.attended).toUpperCase() === 'YES') apiFail_('VALIDATION_ERROR', '該學生已有出席紀錄，不需跟進');
    r.followUp = status;
    r.followUpNote = note;
    if (status === '已通知' && !r.notifiedAt) r.notifiedAt = nowString_();
    saveRegistrationRow_(r);
    return okEnvelope_({ userID: r.userID, eventID: r.eventID, followUp: r.followUp, note: r.followUpNote, notifiedAt: r.notifiedAt || '' });
  }
  apiFail_('NOT_FOUND', '找不到該學生在此活動的確認報名紀錄');
}

/**
 * 每日自動通知（由 06_Triggers.gs 的 sendAbsenceNotifications 呼叫）。
 * 規則：活動結束後 24 小時內，對「未出席且尚未通知」的學生發送
 *       學生 Email ＋ 家長 Email／SMS 雙重通知；已請假／已豁免者跳過。
 * @return {string} 摘要
 */
function autoNotifyAbsentees_() {
  var now = nowString_();
  var cutoff = Utilities.formatDate(new Date(new Date().getTime() - 24 * 60 * 60 * 1000), CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm');
  var events = readEvents_();
  var regs = readRegistrations_();
  var totalEvents = 0;
  var totalUsers = 0;
  var totalDeliveries = 0;

  for (var i = 0; i < events.length; i++) {
    var ev = events[i];
    if (ev.status !== 'Active') continue;
    if (!ev.eventEnd) continue;
    if (ev.eventEnd > now) continue;
    if (ev.eventEnd < cutoff) continue;   // 只處理最近 24 小時內結束的活動

    // v1.14：自動通知只處理「尚未通知」者，已通知不重寄
    var absent = absentRegistrations_(regs, ev.eventID, ['已通知', '請假', '豁免']);
    if (absent.length === 0) continue;

    var sent = deliverAbsenceNotices_(ev, absent, 'both');
    totalEvents++;
    totalUsers += sent.notifiedUsers;
    totalDeliveries += sent.deliveries.length;
    Logger.log('autoNotifyAbsentees_：%s 通知 %s 人、送出 %s 筆', ev.eventID, sent.notifiedUsers, sent.deliveries.length);
  }

  var msg = 'autoNotifyAbsentees 完成：活動 ' + totalEvents + ' 場、學生 ' + totalUsers + ' 人、送達 ' + totalDeliveries + ' 筆';
  Logger.log(msg);
  return msg;
}
