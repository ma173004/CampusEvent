/**
 * =============================================================================
 * 08_Notify.gs — 家長通知示範接口（v1.8）
 * =============================================================================
 * 目的：示範「通告 → 家長 Email / SMS」在正式環境會怎樣接學校資料庫。
 * 本作業環境沒有學校 SQL，因此：
 *   1. 若有 Parents 工作表（欄位：StudentID, ParentName, ParentEmail, ParentPhone）就讀它；
 *   2. 沒有就依學生資料合成示範聯絡人（Email 用 parent.<userID>@school.edu.hk）。
 *   3. 只「查詢 + 組裝訊息」，不實際發送（sent=false），並回傳等價的 SQL 供報告引用。
 *
 * 請求：?action=notifyParents&userID=T001&eventID=20261020a&channel=both
 *       channel = email | sms | both（預設 both）
 * data：{mode, channel, event, template{title,body}, recipients[], sql{}, log{}, sent, note}
 * =============================================================================
 */

var PARENTS_SHEET = 'Parents';

/** 讀取家長聯絡表；不存在或失敗時回 [] */
function readParents_() {
  try {
    var sheet = getSheet_(PARENTS_SHEET);
    if (!sheet) return [];
    var values = sheet.getDataRange().getValues();
    if (values.length < 2) return [];
    var header = values[0].map(function (h) { return String(h).trim(); });
    var idx = {};
    for (var i = 0; i < header.length; i++) idx[header[i].toLowerCase()] = i;
    var out = [];
    for (var r = 1; r < values.length; r++) {
      var row = values[r];
      var studentID = String(row[idx['studentid']] || '').trim().toUpperCase();
      if (!studentID) continue;
      out.push({
        userID: studentID,
        parentName: String(row[idx['parentname']] || '').trim(),
        email: String(row[idx['parentemail']] || '').trim(),
        phone: String(row[idx['parentphone']] || '').trim()
      });
    }
    return out;
  } catch (e) {
    return [];
  }
}

function maskPhone_(phone) {
  var digits = String(phone || '').replace(/\D/g, '');
  return digits.length < 4 ? '****' : '****' + digits.substring(digits.length - 4);
}

function buildSqlPreview_(eventID, channel) {
  return {
    dialect: 'T-SQL',
    procedure: 'sp_get_parent_contacts',
    statement: "EXEC sp_get_parent_contacts @EventID = '" + eventID + "', @Channel = '" + channel + "';",
    note: '正式環境由學校資料庫以 StudentID JOIN 家長聯絡表取得；本示範用 Parents 工作表或合成資料代替。'
  };
}

function notifyParents_(params) {
  var operator = requireOperator_(params.userID, ['Teacher', 'Admin'], '未授權的操作（只限老師或管理員）');
  var eventID = trimParam_(params, 'eventID');
  if (!eventID) apiFail_('INVALID_PARAM', '缺少參數：eventID');

  var events = readEvents_();
  var ev = getEventById_(events, eventID);
  if (!ev) apiFail_('NOT_FOUND', '活動不存在');
  if (operator.role !== 'Admin' && ev.hostID !== operator.userID) {
    apiFail_('NOT_AUTHORIZED', '只能通知自己負責的活動');
  }

  var channel = (trimParam_(params, 'channel') || 'both').toLowerCase();
  if (['email', 'sms', 'both'].indexOf(channel) < 0) {
    apiFail_('VALIDATION_ERROR', 'channel 只接受 email、sms 或 both');
  }

  var users = readUsers_();
  var regs = readRegistrations_();
  var parents = readParents_();
  var parentMap = {};
  for (var i = 0; i < parents.length; i++) parentMap[parents[i].userID] = parents[i];

  var confirmed = [];
  for (var j = 0; j < regs.length; j++) {
    if (regs[j].eventID === ev.eventID && regs[j].status === 'Confirmed') confirmed.push(regs[j]);
  }
  confirmed.sort(function (a, b) { return a.regTime < b.regTime ? -1 : a.regTime > b.regTime ? 1 : 0; });

  var recipients = [];
  var names = [];
  for (var k = 0; k < confirmed.length; k++) {
    var reg = confirmed[k];
    var u = getUser_(users, reg.userID) || {};
    var par = parentMap[reg.userID] || {
      parentName: '（未登記）',
      email: 'parent.' + String(reg.userID).toLowerCase() + '@school.edu.hk',
      phone: ''
    };
    names.push(u.name || reg.userID);
    recipients.push({
      userID: reg.userID,
      studentName: u.name || '',
      parentName: par.parentName,
      email: channel === 'sms' ? '' : par.email,
      phone: channel === 'email' ? '' : maskPhone_(par.phone),
      channel: channel
    });
  }

  var title = '【活動通知】' + ev.name + '（' + ev.eventStart + '）';
  var body = '貴子女' + (names.length === 1 ? names[0] : '（共 ' + names.length + ' 人）') +
    '已報名「' + ev.name + '」，活動時間為 ' + ev.eventStart + ' 至 ' + ev.eventEnd +
    '，地點：' + ev.location + '。如未能出席請於活動前通知負責老師。';

  return okEnvelope_({
    mode: 'demo',
    channel: channel,
    event: {
      eventID: ev.eventID, name: ev.name,
      eventStart: ev.eventStart, eventEnd: ev.eventEnd, location: ev.location
    },
    template: { title: title, body: body },
    recipients: recipients,
    source: parents.length > 0 ? PARENTS_SHEET : 'fallback',
    parentsCount: parents.length,
    sql: buildSqlPreview_(ev.eventID, channel),
    log: {
      table: 'NotificationLog',
      statement: 'INSERT INTO NotificationLog (EventID, UserID, Channel, SentAt, Status) VALUES (...);'
    },
    sent: false,
    note: '示範模式：只查詢與組裝訊息，未實際發送。家長資料來源：' + (parents.length > 0 ? PARENTS_SHEET + ' 工作表（' + parents.length + ' 筆）' : '合成資料（Parents 工作表為空）') + '；正式發送由 06_Triggers.gs 或學校通訊閘道處理。'
  });
}
