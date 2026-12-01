/**
 * 09_Account.gs —— 帳號管理（v1.9）
 *
 * 這個檔案示範三件事（SBA 用途，不連真實學校系統）：
 *   1. createUser          新增使用者：向「學校 SQL」核對學生編號／姓名／生日，產生預設帳號與初始密碼
 *   2. requestPasswordReset 申請重設密碼：寄送 6 位數驗證碼到學校 Email（示範模式：直接回傳）
 *   3. confirmPasswordReset 輸入驗證碼＋新密碼：驗證碼比對成功才改密碼（雙重驗證）
 *
 * 設計原則：
 *   - 只回傳遮罩後的 Email（p****@school.edu.hk），不回傳完整個資
 *   - 初始密碼「pw + 生日 8 碼」只用於產生雜湊，**不落表**；系統只存 PasswordHash / Salt
 *   - 驗證碼只在快取保留 10 分鐘、最多錯 5 次；快取存的是「驗證碼的雜湊」，不是明文
 *   - 所有操作都要求 Admin（申請重設可由本人或管理員發起）
 */

/* ========== 0. 示範用的「學校 SQL」假資料 ==========
 * 正式部署時，這個函式會改成呼叫學校的 Web API / 內部服務：
 *   EXEC sp_get_student_profile @StudentNo = '2206'
 * 回傳 { studentNo, name, className, grade, birthday, email }
 * 這裡用記憶體陣列模擬，讓 SBA 可以離線示範。 */
var SCHOOL_STUDENTS_DEMO_ = [
  { studentNo: '2206', name: '黃家豪', className: '5A', grade: 'S5', birthday: '2010-03-14', email: 's2206@school.edu.hk' },
  { studentNo: '2207', name: '李美玲', className: '5B', grade: 'S5', birthday: '2010-07-02', email: 's2207@school.edu.hk' },
  { studentNo: '2208', name: '陳志強', className: '4A', grade: 'S4', birthday: '2011-01-25', email: 's2208@school.edu.hk' }
];

/** 模擬「查學校 SQL」：回傳學生資料或 null */
function lookupSchoolStudent_(studentNo) {
  var no = String(studentNo || '').trim();
  for (var i = 0; i < SCHOOL_STUDENTS_DEMO_.length; i++) {
    if (SCHOOL_STUDENTS_DEMO_[i].studentNo === no) return SCHOOL_STUDENTS_DEMO_[i];
  }
  return null;
}

/** 產生初始密碼：pw + 生日 8 碼（例：2010-03-14 → pw20100314） */
function defaultPasswordFromBirthday_(birthday) {
  var digits = String(birthday || '').replace(/[^0-9]/g, '');
  return 'pw' + digits;
}

/** Email 遮罩：只露首字與網域（p****@school.edu.hk） */
function maskEmail_(email) {
  var s = String(email || '');
  var at = s.indexOf('@');
  if (at <= 0) return '（未設定）';
  var name = s.slice(0, at);
  var domain = s.slice(at + 1);
  var head = name.slice(0, 1);
  return head + '****@' + domain;
}

/** 產生 6 位數驗證碼 */
function generateResetCode_() {
  var n = Math.floor(Math.random() * 1000000);
  return ('000000' + n).slice(-6);
}

/** 驗證碼快取鍵 */
function resetCodeKey_(userID) { return 'reset_code_' + String(userID).trim().toUpperCase(); }
function resetAttemptKey_(userID) { return 'reset_attempt_' + String(userID).trim().toUpperCase(); }

/* ========== 1. createUser（POST，Admin） ==========
 * 請求：{"action":"createUser","userID":"U001","studentNo":"2206","role":"Student","club":"","isOfficer":false}
 *   studentNo：學校學生編號（去掉開頭的 S）
 *   其餘（姓名／班別／年級／生日／Email）一律以「學校 SQL」為準，不信任前端輸入
 * 回應：{userID, name, role, email(遮罩), defaultPassword, note, sql:{...}}
 *   defaultPassword 只在建立時回傳一次（示範用；正式版應寄到學校 Email） */
function createUser_(params) {
  requireOperator_(params.userID, ['Admin'], '未授權的操作（只限管理員）');

  var studentNo = trimParam_(params, 'studentNo');
  if (!studentNo) apiFail_('INVALID_PARAM', '缺少參數：studentNo');
  studentNo = studentNo.replace(/^[Ss]/, ''); // 允許輸入 S2206 或 2206
  if (!/^[0-9]{4}$/.test(studentNo)) {
    apiFail_('VALIDATION_ERROR', '學生編號格式應為 4 位數字（例：2206）');
  }

  var role = trimParam_(params, 'role') || 'Student';
  if (role !== 'Student' && role !== 'Teacher' && role !== 'Admin') {
    apiFail_('VALIDATION_ERROR', 'role 必須為 Student / Teacher / Admin');
  }

  var school = lookupSchoolStudent_(studentNo);
  if (!school) {
    apiFail_('NOT_FOUND', '學校資料庫查無此學生編號：' + studentNo + '（請確認學生編號或改為手動建立）', {
      sql: { statement: "EXEC sp_get_student_profile @StudentNo = '" + studentNo + "';" }
    });
  }

  var userID = 'S' + studentNo;
  var users = readUsers_();
  if (getUser_(users, userID)) {
    apiFail_('ALREADY_EXISTS', '使用者已存在：' + userID);
  }

  var birthday = school.birthday;
  var defaultPassword = defaultPasswordFromBirthday_(birthday);
  var salt = generateSalt_();

  var newUser = {
    userID: userID,
    name: school.name,
    role: role,
    password: '',
    email: school.email,
    class: school.className,
    club: trimParam_(params, 'club'),
    grade: school.grade,
    isOfficer: boolParam_(params.isOfficer),
    passwordHash: hashPassword_(defaultPassword, salt),
    salt: salt
  };
  appendSheetObject_('Users', newUser);

  return okEnvelope_({
    userID: userID,
    name: school.name,
    role: role,
    class: school.className,
    grade: school.grade,
    email: maskEmail_(school.email),
    defaultPassword: defaultPassword,
    note: '初始密碼由「生日 8 碼」推導，只在這個畫面顯示一次；正式版應寄到學校 Email 並要求首次登入更改。',
    sql: {
      studentLookup: "EXEC sp_get_student_profile @StudentNo = '" + studentNo + "';",
      insertUser: "INSERT INTO Users (UserID, Name, Role, Email, ClassName, Grade, PasswordHash, Salt) VALUES ('" +
        userID + "', N'" + school.name + "', '" + role + "', '" + school.email + "', '" +
        school.className + "', '" + school.grade + "', <hash>, <salt>);"
    }
  });
}

/* ========== 2. requestPasswordReset（GET，Admin 或本人） ==========
 * 請求：?action=requestPasswordReset&userID=S2206
 * 回應：{userID, email(遮罩), expireMinutes:10, code（示範才回傳）, note, sql:{...}}
 * 正式版：不回傳 code，改由 sendMailSafe_ 寄出 */
function requestPasswordReset_(params) {
  var targetID = trimParam_(params, 'userID');
  if (!targetID) apiFail_('INVALID_PARAM', '缺少參數：userID');

  var users = readUsers_();
  var target = getUser_(users, targetID);
  if (!target) apiFail_('NOT_FOUND', '使用者不存在');

  /* 權限：管理員可重設任何人；其他人只能重設自己 */
  var actor = getUser_(users, trimParam_(params, 'actorID'));
  if (!actor) apiFail_('NOT_AUTHORIZED', '未授權的操作');
  if (actor.role !== 'Admin' && actor.userID !== target.userID) {
    apiFail_('NOT_AUTHORIZED', '只能重設自己的密碼');
  }

  if (!target.email) apiFail_('VALIDATION_ERROR', '此帳號沒有學校 Email，無法寄送驗證碼');

  var code = generateResetCode_();
  var cache = CacheService.getScriptCache();
  cache.put(resetCodeKey_(target.userID), hashPassword_(code, 'reset:' + target.userID), 600); // 10 分鐘
  cache.remove(resetAttemptKey_(target.userID));

  /* 正式版：sendMailSafe_(target.email, '【校園活動管理系統】密碼重設驗證碼', '你的驗證碼：' + code + '（10 分鐘內有效）'); */
  var body = '你的驗證碼：' + code + '（10 分鐘內有效，最多可嘗試 5 次）。如非本人申請，請忽略此信。';
  var mailResult = sendMailSafe_(target.email, '【校園活動管理系統】密碼重設驗證碼', body);

  return okEnvelope_({
    userID: target.userID,
    email: maskEmail_(target.email),
    expireMinutes: 10,
    attemptsLeft: 5,
    /* 示範模式：把驗證碼直接回傳（正式版這行要刪掉） */
    demoCode: code,
    mailSent: mailResult === true,
    note: '示範模式：不實際寄信，驗證碼直接顯示。正式版會寄到學校 Email，畫面只顯示遮罩地址。',
    sql: {
      studentLookup: "EXEC sp_get_student_profile @StudentNo = '" + target.userID.replace(/^S/, '') + "';",
      logReset: "INSERT INTO PasswordResetLog (UserID, RequestedAt, ExpireAt, Status) VALUES ('" +
        target.userID + "', GETDATE(), DATEADD(MINUTE, 10, GETDATE()), 'pending');"
    }
  });
}

/* ========== 3. confirmPasswordReset（POST，Admin 或本人） ==========
 * 請求：{"action":"confirmPasswordReset","userID":"S2206","actorID":"S2206","code":"123456","newPassword":"xxxx"}
 * 成功：更新 PasswordHash / Salt、清空快取；失敗：VALIDATION_ERROR（含剩餘次數） */
function confirmPasswordReset_(params) {
  var targetID = trimParam_(params, 'userID');
  var actorID = trimParam_(params, 'actorID') || targetID;
  var code = trimParam_(params, 'code');
  var newPassword = params.password === undefined || params.password === null ? '' : String(params.password);

  if (!targetID) apiFail_('INVALID_PARAM', '缺少參數：userID');
  if (!code || !/^[0-9]{6}$/.test(code)) apiFail_('VALIDATION_ERROR', '驗證碼應為 6 位數字');
  if (!newPassword || newPassword.length < 8) apiFail_('VALIDATION_ERROR', '新密碼至少 8 個字元');
  if (newPassword === targetID) apiFail_('VALIDATION_ERROR', '新密碼不可與帳號相同');

  var users = readUsers_();
  var actor = getUser_(users, actorID);
  var target = getUser_(users, targetID);
  if (!actor || !target) apiFail_('NOT_AUTHORIZED', '未授權的操作');
  if (actor.role !== 'Admin' && actor.userID !== target.userID) {
    apiFail_('NOT_AUTHORIZED', '只能重設自己的密碼');
  }

  var cache = CacheService.getScriptCache();
  var stored = cache.get(resetCodeKey_(target.userID));
  if (!stored) apiFail_('CODE_EXPIRED', '驗證碼已過期，請重新申請（10 分鐘內有效）');

  var attempts = parseInt(cache.get(resetAttemptKey_(target.userID)) || '0', 10);
  if (attempts >= 5) {
    cache.remove(resetCodeKey_(target.userID));
    apiFail_('TOO_MANY_ATTEMPTS', '嘗試次數過多，請重新申請驗證碼');
  }

  if (!constantTimeEquals_(stored, hashPassword_(code, 'reset:' + target.userID))) {
    cache.put(resetAttemptKey_(target.userID), String(attempts + 1), 600);
    apiFail_('VALIDATION_ERROR', '驗證碼不正確（剩餘 ' + (4 - attempts) + ' 次）', { attemptsLeft: 4 - attempts });
  }

  var salt = generateSalt_();
  target.passwordHash = hashPassword_(newPassword, salt);
  target.salt = salt;
  target.password = '';
  var rowObj = userRow_(target);
  rowObj._row = target._row;
  updateSheetObject_('Users', rowObj);

  cache.remove(resetCodeKey_(target.userID));
  cache.remove(resetAttemptKey_(target.userID));

  return okEnvelope_({
    userID: target.userID,
    note: '密碼已更新，請用新密碼登入。',
    sql: {
      update: "UPDATE Users SET PasswordHash = <hash>, Salt = <salt>, UpdatedAt = GETDATE() WHERE UserID = '" + target.userID + "';"
    }
  });
}
