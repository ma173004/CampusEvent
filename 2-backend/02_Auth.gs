/**
 * =============================================================================
 * 02_Auth.gs · 登录与权限
 * -----------------------------------------------------------------------------
 * 契约对应：3.1 login / 3.11 getUsers / 3.12 updateUserRole
 *           以及 3.7/3.8/3.9 共用的角色校验（Teacher/Admin、Teacher 仅限自己主持的活动）。
 *
 * 说明：v1.6 起密碼以「加鹽 SHA-256 雜湊」儲存（見 07_Utils.gs 的四之二節），
 *       任何 API 都不回傳 Password / PasswordHash / Salt。
 *       舊資料若仍是明文 Password，登入成功後會自動升級為雜湊。
 * =============================================================================
 */

/* ============================== 3.1 login (POST) ============================== */

/**
 * 请求：{"action":"login","userID":"S2201","password":"student123","agreePrivacy":true}
 * 成功：data = { user:{userID,name,role,email,class,club,grade,isOfficer}, now }
 * 失败：PRIVACY_NOT_ACCEPTED / INVALID_PARAM / AUTH_FAILED / ACCOUNT_LOCKED
 *
 * v1.7：
 *   1. 必須 agreePrivacy === true（登入頁勾選《隱私政策》），否則 PRIVACY_NOT_ACCEPTED；
 *   2. 帳號自動去前後空白、不分大小寫；密碼**不 trim**（空格是密碼的一部分）；
 *   3. 同一帳號連續失敗 5 次 → 鎖 15 分鐘（ACCOUNT_LOCKED，含剩餘分鐘）。
 */
function login_(params) {
  var rawID = params.userID === undefined || params.userID === null ? '' : String(params.userID);
  var userID = rawID.trim().toUpperCase();
  var password = params.password === undefined || params.password === null
    ? '' : String(params.password);
  var agree = params.agreePrivacy === true || String(params.agreePrivacy).toLowerCase() === 'true';

  if (!userID) apiFail_('INVALID_PARAM', '缺少參數：userID');
  if (!password) apiFail_('INVALID_PARAM', '缺少參數：password');
  if (!agree) apiFail_('PRIVACY_NOT_ACCEPTED', '請先閱讀並同意《隱私政策》才能登入');

  // 先檢查鎖定：已鎖定時即使密碼正確也不放行
  var lock = getLoginLock_(userID);
  if (lock.locked) {
    apiFail_('ACCOUNT_LOCKED', '登入失敗次數過多，請 ' + lock.remainMinutes + ' 分鐘後再試',
      { remainMinutes: lock.remainMinutes, attempts: lock.attempts });
  }

  var users = readUsers_();
  var user = getUser_(users, userID);
  // 账号不存在或密码不符统一返回同一提示，避免账号枚举
  if (!user || !verifyPassword_(user, password)) {
    var fail = registerLoginFailure_(userID);
    apiFail_('AUTH_FAILED', '帳號或密碼錯誤',
      fail.locked ? { locked: true, remainMinutes: fail.remainMinutes, attempts: fail.attempts }
                  : { attempts: fail.attempts });
  }

  clearLoginFailures_(userID);

  // v1.10：停用／刪除的帳號不可登入（即使密碼正確）
  if (user.status && user.status !== 'Active') {
    apiFail_('ACCOUNT_DISABLED', user.status === 'Deleted'
      ? '此帳號已刪除，請聯絡管理員'
      : '此帳號已被停用，請聯絡管理員');
  }

  // v1.10：停用／刪除的帳號不可登入（即使密碼正確）
  if (user.status && user.status !== 'Active') {
    apiFail_('ACCOUNT_DISABLED', user.status === 'Deleted'
      ? '此帳號已刪除，請聯絡管理員'
      : '此帳號已被停用，請聯絡管理員');
  }

  // v1.6：舊明文密碼登入成功 → 立即升級為雜湊（對使用者無感）
  if (!user.passwordHash && user.password) {
    var salt = generateSalt_();
    var upgraded = userRow_({
      userID: user.userID, name: user.name, role: user.role, email: user.email,
      class: user.class, club: user.club, grade: user.grade, isOfficer: user.isOfficer, status: user.status,
      password: '', passwordHash: hashPassword_(password, salt), salt: salt
    });
    upgraded._row = user._row;
    updateSheetObject_('Users', upgraded);
    user.passwordHash = upgraded.PasswordHash;
    user.salt = upgraded.Salt;
    user.password = '';
  }

  return okEnvelope_({
    user: userPublic_(user),
    now: nowString_()
  });
}

/* ============================== 3.11 getUsers (GET) —— 仅 Admin ============================== */

/**
 * 请求：?action=getUsers&userID=U001
 * data：{users:[{userID,name,role,email,class,club,grade,isOfficer}]}（不返回 Password）
 */
function getUsers_(params) {
  requireOperator_(params.userID, ['Admin'], '未授權的操作（只限管理員）');
  var users = readUsers_();
  var list = [];
  for (var i = 0; i < users.length; i++) {
    list.push(userPublic_(users[i]));
  }
  return okEnvelope_({ users: list });
}

/* ============================== 3.12 updateUserRole (POST) —— 仅 Admin ============================== */

/**
 * 请求：{"action":"updateUserRole","userID":"U001","targetUserID":"S2203","role":"Teacher"}
 * data：{userID, role}；role 非法 → VALIDATION_ERROR；目标不存在 → NOT_FOUND
 */
function updateUserRole_(params) {
  requireOperator_(params.userID, ['Admin'], '未授權的操作（只限管理員）');

  var targetUserID = trimParam_(params, 'targetUserID');
  if (!targetUserID) apiFail_('INVALID_PARAM', '缺少參數：targetUserID');

  var role = params.role === undefined || params.role === null ? '' : String(params.role).trim();
  if (role !== 'Student' && role !== 'Teacher' && role !== 'Admin') {
    apiFail_('VALIDATION_ERROR', 'role 必須為 Student / Teacher / Admin');
  }

  var users = readUsers_();
  var target = getUser_(users, targetUserID);
  if (!target) apiFail_('NOT_FOUND', '使用者不存在');

  target.role = role;
  var rowObj = userRow_(target);
  rowObj._row = target._row;
  updateSheetObject_('Users', rowObj);

  return okEnvelope_({ userID: target.userID, role: target.role });
}

/* ============================== 权限校验辅助 ============================== */

/** 取参数并 trim（GAS 的 e.parameter 全是字符串） */
function trimParam_(params, key) {
  if (!params) return '';
  var v = params[key];
  if (v === undefined || v === null) return '';
  return String(v).trim();
}

/**
 * 要求操作者为指定角色之一。
 * @param {string} userID 操作者
 * @param {string[]} roles 允许角色，如 ['Teacher','Admin']
 * @param {string} message 失败提示
 * @return 用户对象
 */
function requireOperator_(userID, roles, message) {
  var id = userID === undefined || userID === null ? '' : String(userID);
  var users = readUsers_();
  var user = getUser_(users, id);
  if (!user) {
    apiFail_('NOT_AUTHORIZED', message || '未授權的操作（使用者不存在）');
  }
  if (roles && roles.length > 0 && !contains_(roles, user.role)) {
    apiFail_('NOT_AUTHORIZED', message || '未授權的操作（權限不足）');
  }
  return user;
}

/** Teacher 只能操作 HostID 为自己的活动；Admin 不限（契约 3.7 权限） */
function requireHostOrAdmin_(operator, event) {
  if (operator.role === 'Admin') return;
  if (operator.role === 'Teacher' && event.hostID === operator.userID) return;
  apiFail_('NOT_AUTHORIZED', '未授權的操作（只可管理自己主持的活動）');
}

/** 取活动，不存在 / 缺参数时报错（契约 3.3 NOT_FOUND） */
function requireEvent_(params) {
  var eventID = trimParam_(params, 'eventID');
  if (!eventID) apiFail_('INVALID_PARAM', '缺少參數：eventID');
  var events = readEvents_();
  var event = getEventById_(events, eventID);
  if (!event) apiFail_('NOT_FOUND', '活動不存在');
  return event;
}
