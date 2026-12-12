/* =============================================================================
 * CampusEventSystem · 本地 Node mock server（零依赖，仅用 Node 内置模块）
 * -----------------------------------------------------------------------------
 * 作用：
 *   1. 在 http://127.0.0.1:8787/api 上完整实现 3-docs/05_API契约与数据字典.md 的
 *      API 语义（与 GAS 后端逻辑一一对应，错误码/业务顺序完全一致）；
 *   2. 静态托管 1-frontend 目录，直接打开 http://127.0.0.1:8787/ 即可演示；
 *   3. 内存种子数据 = 契约第 5 节；进程退出即重置，无需数据库。
 *
 * 启动：node 4-local-demo/server.js      （端口可用环境变量 PORT 覆盖）
 * 依赖：无（http / fs / path / url 内置模块）
 * 约定：所有 API 一律 HTTP 200，用 JSON 的 success 字段区分成功/失败。
 * =========================================================================== */

'use strict';

var http = require('http');
var fs = require('fs');
var path = require('path');
var crypto = require('crypto');
var urlLib = require('url');

var VERSION = '1.15';

/* -----------------------------------------------------------------------------
 * v1.9（帳號管理示範）用的「學校 SQL」假資料與驗證碼快取
 * 正式版會改成呼叫學校的資料庫或內部 API，見 2-backend/09_Account.gs
 * --------------------------------------------------------------------------- */
var SCHOOL_STUDENTS = [
  { studentNo: '2206', name: '黃家豪', className: '5A', grade: 'S5', birthday: '2010-03-14', email: 's2206@school.edu.hk' },
  { studentNo: '2207', name: '李美玲', className: '5B', grade: 'S5', birthday: '2010-07-02', email: 's2207@school.edu.hk' },
  { studentNo: '2208', name: '陳志強', className: '4A', grade: 'S4', birthday: '2011-01-25', email: 's2208@school.edu.hk' }
];
var RESET_CODES = {};   // userID -> { codeHash, expireAt, attempts }
var TZ = 'Asia/Hong_Kong';
var PORT = parseInt(process.env.PORT, 10) || 8787;
var API_PREFIX = '/api';
var FRONTEND_ROOT = path.resolve(__dirname, '..', '1-frontend');
var BODY_LIMIT = 1024 * 1024; // 1MB，防止异常大请求

/* 示範／測試用固定時鐘：CES_NOW='2026-10-18 09:00' 可讓種子資料永遠「未來可報名」。
   不設定時使用真實時間（一般本機示範）。 */
var NOW_OVERRIDE = process.env.CES_NOW ? String(process.env.CES_NOW).trim().replace(' ', 'T') : '';

function clockNow() {
  if (!NOW_OVERRIDE) return new Date();
  var d = new Date(NOW_OVERRIDE);
  return isNaN(d.getTime()) ? new Date() : d;
}

/* =============================================================================
 * 一、通用工具（对应 GAS 07_Utils.gs）
 * =========================================================================== */

/* ------------------- v1.6：密码杂凑（对应 GAS 07_Utils.gs 四之二节） ------------------- */

/** 随机 salt（16 bytes → 32 hex）。GAS 用 Math.random 混合，这里用 crypto 更标准。 */
function generateSalt() {
  return crypto.randomBytes(16).toString('hex');
}

/** SHA-256( salt + ':' + password ) → 64 字 hex（与 GAS hashPassword_ 完全一致） */
function hashPassword(password, salt) {
  var input = String(salt == null ? '' : salt) + ':' + String(password == null ? '' : password);
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

/** 定时比较，避免以响应时间推测密码 */
function constantTimeEquals(a, b) {
  a = String(a == null ? '' : a);
  b = String(b == null ? '' : b);
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** 优先比对 hash；旧资料只有明文 password 时退回明文（登入后会升级） */
function verifyPassword(user, password) {
  if (!user) return false;
  if (user.passwordHash && user.salt) {
    return constantTimeEquals(hashPassword(password, user.salt), user.passwordHash);
  }
  if (user.password) return constantTimeEquals(password, user.password);
  return false;
}

/** 舊明文 → hash（教学/演示用；mock 重置后种子已是 hash，通常无需调用） */
function migratePassword(user, plainPassword) {
  var salt = generateSalt();
  user.passwordHash = hashPassword(plainPassword, salt);
  user.salt = salt;
  user.password = '';
  return user;
}

/* ------------------- v1.7：登入失敗鎖定（对应 GAS 07_Utils.gs 四之三节） ------------------- */

var LOGIN_MAX_FAIL = 5;
var LOGIN_LOCK_MINUTES = 15;
var LOGIN_FAIL_MAP = {};   // userID -> { attempts, lockedUntil }

function loginFailKey(userID) {
  return String(userID == null ? '' : userID).trim().toUpperCase();
}

function getLoginLock(userID) {
  var st = LOGIN_FAIL_MAP[loginFailKey(userID)];
  if (!st) return { locked: false, attempts: 0, remainMinutes: 0 };
  var locked = !!(st.lockedUntil && st.lockedUntil > Date.now());
  return {
    locked: locked,
    attempts: st.attempts || 0,
    remainMinutes: locked ? Math.max(1, Math.ceil((st.lockedUntil - Date.now()) / 60000)) : 0
  };
}

function registerLoginFailure(userID) {
  var key = loginFailKey(userID);
  var st = LOGIN_FAIL_MAP[key] || { attempts: 0 };
  st.attempts = (st.attempts || 0) + 1;
  if (st.attempts >= LOGIN_MAX_FAIL) {
    st.lockedUntil = Date.now() + LOGIN_LOCK_MINUTES * 60000;
  }
  LOGIN_FAIL_MAP[key] = st;
  var locked = st.attempts >= LOGIN_MAX_FAIL;
  return { locked: locked, attempts: st.attempts, remainMinutes: locked ? LOGIN_LOCK_MINUTES : 0 };
}

function clearLoginFailures(userID) {
  delete LOGIN_FAIL_MAP[loginFailKey(userID)];
}

function pad2(n) {
  return (n < 10 ? '0' : '') + n;
}

function pad3(n) {
  var s = String(n);
  while (s.length < 3) s = '0' + s;
  return s;
}

/** 当前时间字符串 'YYYY-MM-DD HH:mm'（固定 Asia/Hong_Kong，与契约一致） */
function nowStr() {
  return formatDateTime(clockNow());
}

/** Date -> 'YYYY-MM-DD HH:mm'（Asia/Hong_Kong） */
function formatDateTime(d) {
  var parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(d);
  var map = {};
  parts.forEach(function (p) { map[p.type] = p.value; });
  var hour = map.hour === '24' ? '00' : map.hour;
  return map.year + '-' + map.month + '-' + map.day + ' ' + hour + ':' + map.minute;
}

/** Date -> 'YYYY-MM-DD'（Asia/Hong_Kong） */
function formatDate(d) {
  return formatDateTime(d).substring(0, 10);
}

/** 从日期时间字符串取日期部分 */
function dateOnly(dt) {
  return String(dt || '').substring(0, 10);
}

/** 统一的日期时间合法性校验：'YYYY-MM-DD HH:mm' */
function isValidDateTime(s) {
  if (typeof s !== 'string') return false;
  var m = s.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/);
  if (!m) return false;
  var y = parseInt(m[1], 10), mo = parseInt(m[2], 10), da = parseInt(m[3], 10);
  var hh = parseInt(m[4], 10), mi = parseInt(m[5], 10);
  if (mo < 1 || mo > 12 || da < 1 || da > 31 || hh > 23 || mi > 59) return false;
  var d = new Date(Date.UTC(y, mo - 1, da, hh, mi));
  return d.getUTCFullYear() === y && d.getUTCMonth() === mo - 1 && d.getUTCDate() === da;
}

function isAll(v) {
  return String(v == null ? '' : v).trim().toUpperCase() === 'ALL';
}

/** '美術學會,義工團' / 'S5，S6' -> ['美術學會','義工團'] */
function splitList(v) {
  return String(v == null ? '' : v)
    .split(/[,，]/)
    .map(function (s) { return s.trim(); })
    .filter(function (s) { return s.length > 0; });
}

function toBool(v) {
  return v === true || String(v == null ? '' : v).toUpperCase() === 'TRUE';
}

function toInt(v, def) {
  if (v === undefined || v === null || v === '') return def;
  var n = parseInt(v, 10);
  return isNaN(n) ? def : n;
}

/** 任意输入转布尔（true / 'TRUE' / 'Yes' / 1）—— 契约 7.4 isMandatory */
function boolParam(v) {
  if (v === true) return true;
  var s = String(v == null ? '' : v).trim().toUpperCase();
  return s === 'TRUE' || s === 'YES' || s === '1';
}

/**
 * 契约 7.2：資格選項白名單（與 GAS 07_Utils.gs 完全一致）
 * 空字串或 ALL → 'ALL'；否則每個值都必須在白名單內。
 */
var CLASS_OPTIONS = ['1A', '1B', '1C', '1D', '2A', '2B', '2C', '2D', '3A', '3B', '3C', '3D',
  '4A', '4B', '4C', '4D', '5A', '5B', '5C', '5D', '6A', '6B', '6C', '6D'];
var GRADE_OPTIONS = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'];
var CLUB_OPTIONS = ['學生會', '美術學會', '體育學會', '音樂學會', '戲劇學會',
  '義工團', '圖書館學會', '科學學會', '環保學會', '攝影學會'];

function validateOptionList(value, options, label) {
  var raw = String(value == null ? '' : value).trim();
  if (raw === '' || isAll(raw)) return 'ALL';

  var parts = splitList(raw);
  var bad = [];
  var good = [];
  parts.forEach(function (part) {
    if (options.indexOf(part) !== -1) {
      if (good.indexOf(part) === -1) good.push(part);
    } else if (bad.indexOf(part) === -1) {
      bad.push(part);
    }
  });
  if (bad.length > 0) {
    fail('VALIDATION_ERROR', label + '含無效值：' + bad.join(','));
  }
  return good.length > 0 ? good.join(',') : 'ALL';
}

/** 契约 8.2 rule 欄位：不限 → 'ALL'，有限制 → 陣列（例 ["1A","1B"]） */
function previewRuleValue(normalized) {
  return isAll(normalized) ? 'ALL' : splitList(normalized);
}

/* =============================================================================
 * 二、种子数据（契约第 5 节，GAS setupDatabase() 与 mock 共用同一份）
 * =========================================================================== */

function createSeedData() {
  var users = [
    { userID: 'U001', name: '陳主任', role: 'Admin', password: 'admin123', email: 'admin@school.edu.hk', class: '', club: '', grade: '', isOfficer: false },
    { userID: 'T001', name: '李老師', role: 'Teacher', password: 'teacher123', email: 't001@school.edu.hk', class: '', club: '美術學會,義工團', grade: '', isOfficer: false },
    { userID: 'T002', name: '黃老師', role: 'Teacher', password: 'teacher123', email: 't002@school.edu.hk', class: '', club: '體育學會', grade: '', isOfficer: false },
    { userID: 'S2201', name: '王小明', role: 'Student', password: 'student123', email: 's2201@school.edu.hk', class: '5A', club: '美術學會,義工團', grade: 'S5', isOfficer: true },
    { userID: 'S2202', name: '李小花', role: 'Student', password: 'student123', email: 's2202@school.edu.hk', class: '5B', club: '美術學會', grade: 'S5', isOfficer: false },
    { userID: 'S2203', name: '張大文', role: 'Student', password: 'student123', email: 's2203@school.edu.hk', class: '4A', club: '體育學會', grade: 'S4', isOfficer: false },
    { userID: 'S2204', name: '陳小美', role: 'Student', password: 'student123', email: 's2204@school.edu.hk', class: '6A', club: '義工團', grade: 'S6', isOfficer: false },
    { userID: 'S2205', name: '林小強', role: 'Student', password: 'student123', email: 's2205@school.edu.hk', class: '4B', club: '無', grade: 'S4', isOfficer: false }
  ];

  // v1.6：種子帳號的明文只在啟動瞬間用來計算雜湊，資料層不保留（與 GAS seedUserRow_ 行為一致）
  users.forEach(function (u) {
    u.status = 'Active';
    if (!u.password) return;
    migratePassword(u, u.password);
  });

  var events = [
    seedEvent('20260925a', '中秋節慶祝會', '其他', '禮堂', '2026-09-10 08:00', '2026-09-20 18:00', '2026-09-25 15:00', '2026-09-25 17:00', 'ALL', 'ALL', 'ALL', false, 100, 'T002', true),
    seedEvent('20261020a', '旅行日介紹工作坊', '學術', '禮堂', '2026-10-10 08:00', '2026-10-19 18:00', '2026-10-20 09:00', '2026-10-20 12:00', 'ALL', 'ALL', 'ALL', false, 60, 'T001'),
    seedEvent('20261020b', '圖書館導賞', '學術', '圖書館', '2026-10-10 08:00', '2026-10-19 18:00', '2026-10-20 14:00', '2026-10-20 15:30', 'ALL', 'ALL', 'ALL', false, 30, 'T002'),
    seedEvent('20261021a', '園藝工作坊（候補示範）', '其他', '校園花園', '2026-10-10 08:00', '2026-10-20 18:00', '2026-10-21 15:00', '2026-10-21 17:00', 'ALL', 'ALL', 'ALL', false, 2, 'T001'),
    seedEvent('20261022a', '美術學會寫生比賽', '藝術', '校園花園', '2026-10-12 08:00', '2026-10-21 23:59', '2026-10-22 14:00', '2026-10-22 17:00', 'ALL', '美術學會', 'ALL', false, 20, 'T001'),
    seedEvent('20261024a', '義工團老人院探訪', '服務', '安老院（校外）', '2026-10-12 08:00', '2026-10-22 18:00', '2026-10-24 09:00', '2026-10-24 12:00', 'ALL', '義工團', 'ALL', false, 15, 'T001'),
    seedEvent('20261028a', '籃球友誼賽', '體育', '籃球場', '2026-10-15 08:00', '2026-10-26 18:00', '2026-10-28 15:30', '2026-10-28 17:30', 'ALL', '體育學會', 'ALL', false, 30, 'T002'),
    seedEvent('20261031a', '萬聖節派對', '其他', '學生活動中心', '2026-10-15 08:00', '2026-10-29 18:00', '2026-10-31 18:00', '2026-10-31 21:00', 'ALL', 'ALL', 'ALL', true, 30, 'T001'),
    seedEvent('20261103a', '升學講座', '講座', '禮堂', '2026-10-15 08:00', '2026-11-01 18:00', '2026-11-03 14:00', '2026-11-03 16:00', 'ALL', 'ALL', 'S5,S6', false, 200, 'T002'),
    seedEvent('20261019a', '升旗禮（必須參加示範）', '其他', '操場', '2026-10-15 08:00', '2026-10-18 18:00', '2026-10-19 08:00', '2026-10-19 08:30', 'ALL', 'ALL', 'ALL', false, 0, 'T001', true)
  ];

  var registrations = [
    seedReg('R20260911090000001', '20260925a', 'S2201', 'Confirmed', 'Yes', '2026-09-11 09:00'),
    seedReg('R20260911090000002', '20260925a', 'S2202', 'Confirmed', 'Yes', '2026-09-11 10:00'),
    seedReg('R20260911090000003', '20260925a', 'S2204', 'Confirmed', 'No', '2026-09-12 09:00'),
    seedReg('R20260912100000011', '20260925a', 'S2203', 'Confirmed', 'No', '2026-09-12 10:00'),
    seedReg('R20260912110000012', '20260925a', 'S2205', 'Confirmed', 'No', '2026-09-12 11:00'),
    seedReg('R20261011090000004', '20261020a', 'S2201', 'Confirmed', 'No', '2026-10-11 09:00'),
    seedReg('R20261011090000005', '20261020a', 'S2202', 'Confirmed', 'No', '2026-10-11 10:00'),
    seedReg('R20261011090000006', '20261021a', 'S2201', 'Confirmed', 'No', '2026-10-11 11:00'),
    seedReg('R20261011090000007', '20261021a', 'S2202', 'Confirmed', 'No', '2026-10-11 12:00'),
    seedReg('R20261011090000008', '20261021a', 'S2203', 'Waitlist', 'No', '2026-10-11 13:00'),
    seedReg('R20261013090000009', '20261022a', 'S2201', 'Confirmed', 'No', '2026-10-13 09:00'),
    seedReg('R20261016090000010', '20261028a', 'S2203', 'Confirmed', 'No', '2026-10-16 09:00'),
    // 20261019a 升旗禮（必須參加示範）自動報名（模擬 autoEnroll 結果）
    seedReg('R20261016090000013', '20261019a', 'S2201', 'Confirmed', 'No', '2026-10-16 09:00'),
    seedReg('R20261016090100014', '20261019a', 'S2202', 'Confirmed', 'No', '2026-10-16 09:01'),
    seedReg('R20261016090200015', '20261019a', 'S2203', 'Confirmed', 'No', '2026-10-16 09:02'),
    seedReg('R20261016090300016', '20261019a', 'S2204', 'Confirmed', 'No', '2026-10-16 09:03'),
    seedReg('R20261016090400017', '20261019a', 'S2205', 'Confirmed', 'No', '2026-10-16 09:04')
  ];

  var holidays = [
    { date: '2026-10-01', name: '國慶日' },
    { date: '2026-10-18', name: '重陽節' },
    { date: '2026-12-25', name: '聖誕節' },
    { date: '2027-01-01', name: '元旦' }
  ];

  return {
    users: users, events: events, registrations: registrations, holidays: holidays,
    parents: seedParents(), notifications: []   // v1.14：NotificationLog
  };
}

function seedEvent(eventID, name, category, location, regStart, regEnd, eventStart, eventEnd,
                   eligibleClasses, eligibleClubs, eligibleGrades, requireOfficer, maxQuota, hostID,
                   isMandatory) {
  return {
    eventID: eventID, name: name, category: category, location: location,
    regStart: regStart, regEnd: regEnd, eventStart: eventStart, eventEnd: eventEnd,
    eligibleClasses: eligibleClasses, eligibleClubs: eligibleClubs, eligibleGrades: eligibleGrades,
    requireOfficer: requireOfficer, maxQuota: maxQuota, hostID: hostID,
    description: '', status: 'Active', createdAt: '2026-10-01 09:00',
    isMandatory: isMandatory === true
  };
}

function seedReg(regID, eventID, userID, status, attended, regTime) {
  return {
    regID: regID, eventID: eventID, userID: userID, status: status, attended: attended, regTime: regTime,
    // v1.14：未出席跟進（待跟進／已通知／請假／豁免）
    followUp: '待跟進', followUpNote: '', notifiedAt: ''
  };
}

/** 内存数据库：进程启动时 seed 一次，重启即重置 */
var DATA = createSeedData();

function resetData() {
  DATA = createSeedData();
}

/* =============================================================================
 * 三、错误与统一响应
 * =========================================================================== */

function ApiError(code, message, data) {
  this.code = code;
  this.message = message;
  this.data = data === undefined ? null : data;
}
ApiError.prototype = Object.create(Error.prototype);
ApiError.prototype.constructor = ApiError;

function fail(code, message, data) {
  throw new ApiError(code, message, data);
}

function ok(data, extra) {
  var res = { success: true, data: data };
  if (extra) {
    Object.keys(extra).forEach(function (k) { res[k] = extra[k]; });
  }
  return res;
}

/* =============================================================================
 * 四、数据读取 / 通用逻辑（对应 GAS 07_Utils.gs + 各业务文件）
 * =========================================================================== */

function getUser(userID) {
  // v1.7：自動去前後空白、不分大小寫
  var id = String(userID == null ? '' : userID).trim().toUpperCase();
  if (!id) return null;
  for (var i = 0; i < DATA.users.length; i++) {
    if (String(DATA.users[i].userID).trim().toUpperCase() === id) return DATA.users[i];
  }
  return null;
}

function userPublic(u) {
  return {
    userID: u.userID, name: u.name, role: u.role, email: u.email,
    class: u.class, club: u.club, grade: u.grade, isOfficer: !!u.isOfficer,
    status: u.status || 'Active'
  };
}

function getEvent(eventID) {
  var id = String(eventID == null ? '' : eventID);
  for (var i = 0; i < DATA.events.length; i++) {
    if (DATA.events[i].eventID === id) return DATA.events[i];
  }
  return null;
}

function getRegistrations() {
  return DATA.registrations;
}

function regsOfEvent(eventID) {
  return DATA.registrations.filter(function (r) { return r.eventID === eventID; });
}

function regsOfUser(userID) {
  return DATA.registrations.filter(function (r) { return r.userID === userID; });
}

function countByStatus(eventID, status) {
  return DATA.registrations.filter(function (r) {
    return r.eventID === eventID && r.status === status;
  }).length;
}

/** 当前用户对该活动的报名状态：Confirmed > Waitlist > Cancelled > null */
function myStatusOf(eventID, userID) {
  if (!userID) return null;
  var rows = DATA.registrations.filter(function (r) {
    return r.eventID === eventID && r.userID === userID;
  });
  if (rows.length === 0) return null;
  var has = function (s) {
    return rows.some(function (r) { return r.status === s; });
  };
  if (has('Confirmed')) return 'Confirmed';
  if (has('Waitlist')) return 'Waitlist';
  if (has('Cancelled')) return 'Cancelled';
  return null;
}

/** 该用户某活动的有效报名（非 Cancelled） */
function activeRegOf(userID, eventID) {
  var rows = DATA.registrations.filter(function (r) {
    return r.eventID === eventID && r.userID === userID && r.status !== 'Cancelled';
  });
  return rows.length > 0 ? rows[0] : null;
}

function sortByRegTime(a, b) {
  if (a.regTime !== b.regTime) return a.regTime < b.regTime ? -1 : 1;
  return a.regID < b.regID ? -1 : (a.regID > b.regID ? 1 : 0);
}

/* ---------------------- 资格校验（契约 3.5 第 2 步） ---------------------- */

function checkEligibility(user, ev) {
  var reasons = [];

  if (!isAll(ev.eligibleClasses)) {
    var classes = splitList(ev.eligibleClasses);
    if (classes.length > 0 && classes.indexOf(user.class) === -1) {
      reasons.push('限 ' + classes.join(','));
    }
  }
  if (!isAll(ev.eligibleClubs)) {
    var clubs = splitList(ev.eligibleClubs);
    var mineClubs = splitList(user.club);
    var hit = false;
    for (var i = 0; i < clubs.length; i++) {
      if (mineClubs.indexOf(clubs[i]) !== -1) { hit = true; break; }
    }
    if (clubs.length > 0 && !hit) {
      reasons.push('限 ' + clubs.join(','));
    }
  }
  if (!isAll(ev.eligibleGrades)) {
    var grades = splitList(ev.eligibleGrades);
    if (grades.length > 0 && grades.indexOf(user.grade) === -1) {
      reasons.push('限 ' + grades.join(','));
    }
  }
  if (toBool(ev.requireOfficer) && !toBool(user.isOfficer)) {
    reasons.push('僅限幹事');
  }

  return { eligible: reasons.length === 0, reason: reasons.join('；') };
}

/* ------------------- 撞期（契约 3.5 第 6 步 / EventView.hasConflict） ------------------- */

function getConflicts(userID, targetEvent) {
  if (!userID || !targetEvent) return [];
  var targetDay = dateOnly(targetEvent.eventStart);
  var out = [];
  var seen = {};

  DATA.registrations.forEach(function (r) {
    if (r.userID !== userID || r.status !== 'Confirmed') return;
    if (r.eventID === targetEvent.eventID) return;
    if (seen[r.eventID]) return;
    var other = getEvent(r.eventID);
    if (!other) return;
    if (other.status === 'Cancelled') return;
    if (dateOnly(other.eventStart) !== targetDay) return;
    seen[r.eventID] = true;
    out.push({
      eventID: other.eventID, name: other.name,
      eventStart: other.eventStart, eventEnd: other.eventEnd
    });
  });

  out.sort(function (a, b) {
    if (a.eventStart !== b.eventStart) return a.eventStart < b.eventStart ? -1 : 1;
    return a.eventID < b.eventID ? -1 : 1;
  });
  return out;
}

/* ------------------------------ EventView ------------------------------ */

function buildEventView(ev, userID) {
  var regs = regsOfEvent(ev.eventID);
  var registeredCount = 0;
  var waitlistCount = 0;
  regs.forEach(function (r) {
    if (r.status === 'Confirmed') registeredCount++;
    else if (r.status === 'Waitlist') waitlistCount++;
  });

  var user = userID ? getUser(userID) : null;
  var elig = user ? checkEligibility(user, ev) : { eligible: true, reason: '' };
  var conflicts = user ? getConflicts(userID, ev) : [];
  var host = getUser(ev.hostID);
  var now = nowStr();
  var remaining = (Number(ev.maxQuota) === 0) ? null : Math.max(0, Number(ev.maxQuota) - registeredCount);

  return {
    eventID: ev.eventID,
    name: ev.name,
    category: ev.category,
    location: ev.location,
    regStart: ev.regStart,
    regEnd: ev.regEnd,
    eventStart: ev.eventStart,
    eventEnd: ev.eventEnd,
    eligibleClasses: ev.eligibleClasses,
    eligibleClubs: ev.eligibleClubs,
    eligibleGrades: ev.eligibleGrades,
    requireOfficer: toBool(ev.requireOfficer),
    maxQuota: Number(ev.maxQuota),
    hostID: ev.hostID,
    hostName: host ? host.name : '',
    description: ev.description || '',
    status: ev.status,
    createdAt: ev.createdAt,
    registeredCount: registeredCount,
    waitlistCount: waitlistCount,
    remaining: remaining,
    myStatus: user ? myStatusOf(ev.eventID, userID) : null,
    isEligible: elig.eligible,
    eligibleReason: elig.reason,
    hasConflict: conflicts.length > 0,
    isFull: remaining === 0,
    isRegOpen: now >= ev.regStart && now <= ev.regEnd,
    // 契约 7.3：必须参加 / 是否已开始
    isMandatory: !!ev.isMandatory,
    started: now >= ev.eventStart
  };
}

/* ------------------------- 权限辅助（契约 3.7/3.8/3.9/3.11/3.12） ------------------------- */

function requireOperator(userID, roles, errMessage) {
  var u = getUser(userID);
  if (!u) fail('NOT_AUTHORIZED', errMessage || '未授權的操作（使用者不存在）');
  if (roles && roles.indexOf(u.role) === -1) {
    fail('NOT_AUTHORIZED', errMessage || '未授權的操作（權限不足）');
  }
  return u;
}

/** Teacher 只能操作 HostID 为自己的活动；Admin 不限 */
function requireHostOrAdmin(operator, ev) {
  if (operator.role === 'Admin') return;
  if (operator.role === 'Teacher' && ev.hostID === operator.userID) return;
  fail('NOT_AUTHORIZED', '未授權的操作（只可管理自己主持的活動）');
}

function requireEvent(eventID) {
  if (!eventID) fail('INVALID_PARAM', '缺少參數：eventID');
  var ev = getEvent(eventID);
  if (!ev) fail('NOT_FOUND', '活動不存在');
  return ev;
}

/* --------------------------- EventID 生成（契约 1.2） --------------------------- */
/* 规则：EventStart 的 yyyymmdd + 小写字母序号：20261020a、20261020b … 26 个用完则 aa、ab … */

function letterSeq(n) {
  var s = '';
  n = n + 1;
  while (n > 0) {
    var r = (n - 1) % 26;
    s = String.fromCharCode(97 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function generateEventID(eventStart) {
  var base = String(eventStart || '').substring(0, 10).replace(/-/g, '');
  var used = {};
  DATA.events.forEach(function (ev) {
    if (ev.eventID.indexOf(base) === 0) {
      var suffix = ev.eventID.substring(base.length);
      if (/^[a-z]+$/.test(suffix)) used[suffix] = true;
    }
  });
  var i = 0;
  while (used[letterSeq(i)]) i++;
  return base + letterSeq(i);
}

/* --------------------------- RegID 生成（契约 1.3） --------------------------- */
/* 'R' + yyyymmddHHmmss + 3 位随机数字 */

function generateRegID() {
  var ts = nowStamp();
  var rand = Math.floor(Math.random() * 1000);
  return 'R' + ts + pad3(rand);
}

/** 当前 'YYYYMMDDHHmmss'（契约 1.3 RegID 用，秒级） */
function nowStamp() {
  var parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).formatToParts(clockNow());
  var map = {};
  parts.forEach(function (p) { map[p.type] = p.value; });
  var hour = map.hour === '24' ? '00' : map.hour;
  return map.year + map.month + map.day + hour + map.minute + map.second;
}

function newRegID() {
  var id;
  var guard = 0;
  do {
    id = generateRegID();
    guard++;
  } while (DATA.registrations.some(function (r) { return r.regID === id; }) && guard < 50);
  return id;
}

/* =============================================================================
 * 五、API 实现（契约 3.1 – 3.13）
 * =========================================================================== */

var ACTIONS = {};

/* 3.1 login (POST) */
ACTIONS.login = function (p) {
  var userID = String(p.userID == null ? '' : p.userID).trim().toUpperCase();
  var password = String(p.password == null ? '' : p.password);
  var agree = p.agreePrivacy === true || String(p.agreePrivacy).toLowerCase() === 'true';
  if (!userID) fail('INVALID_PARAM', '缺少參數：userID');
  if (!password) fail('INVALID_PARAM', '缺少參數：password');
  if (!agree) fail('PRIVACY_NOT_ACCEPTED', '請先閱讀並同意《隱私政策》才能登入');

  var lock = getLoginLock(userID);
  if (lock.locked) {
    fail('ACCOUNT_LOCKED', '登入失敗次數過多，請 ' + lock.remainMinutes + ' 分鐘後再試',
      { remainMinutes: lock.remainMinutes, attempts: lock.attempts });
  }

  var u = getUser(userID);
  // v1.6：改用加鹽 SHA-256 雜湊比對（與 GAS verifyPassword_ 一致）
  if (!u || !verifyPassword(u, password)) {
    var f = registerLoginFailure(userID);
    fail('AUTH_FAILED', '帳號或密碼錯誤',
      f.locked ? { locked: true, remainMinutes: f.remainMinutes, attempts: f.attempts }
               : { attempts: f.attempts });
  }
  clearLoginFailures(userID);

  // v1.10：停用／刪除的帳號不可登入（即使密碼正確）
  if (u.status && u.status !== 'Active') {
    fail('ACCOUNT_DISABLED', u.status === 'Deleted' ? '此帳號已刪除，請聯絡管理員' : '此帳號已被停用，請聯絡管理員');
  }

  return ok({ user: userPublic(u), now: nowStr() });
};

/* 3.2 getEvents (GET) */
ACTIONS.getEvents = function (p) {
  var userID = p.userID ? String(p.userID) : '';
  var sort = String(p.sort == null ? '' : p.sort).toLowerCase() || 'time';
  var now = nowStr();

  var list = DATA.events.slice();
  if (sort === 'latest') {
    list.sort(function (a, b) {
      if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
      return a.eventID < b.eventID ? 1 : -1;
    });
  } else {
    list.sort(function (a, b) {
      if (a.eventStart !== b.eventStart) return a.eventStart < b.eventStart ? -1 : 1;
      return a.eventID < b.eventID ? -1 : 1;
    });
  }

  var events = list.map(function (ev) { return buildEventView(ev, userID); });
  return ok({ now: now, events: events });
};

/* 3.3 getEvent (GET) */
ACTIONS.getEvent = function (p) {
  var ev = requireEvent(p.eventID);
  return ok({ event: buildEventView(ev, p.userID ? String(p.userID) : '') });
};

/* 3.4 getCalendarData (GET) */
ACTIONS.getCalendarData = function (p) {
  var userID = p.userID ? String(p.userID) : '';
  var now = nowStr();

  var holidays = DATA.holidays.slice().sort(function (a, b) {
    return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0);
  }).map(function (h) { return { date: h.date, name: h.name }; });

  var events = DATA.events.slice().sort(function (a, b) {
    if (a.eventStart !== b.eventStart) return a.eventStart < b.eventStart ? -1 : 1;
    return a.eventID < b.eventID ? -1 : 1;
  }).map(function (ev) {
    var type = 'other';
    var mine = userID ? myStatusOf(ev.eventID, userID) : null;
    if (userID && ev.hostID === userID) type = 'host';
    else if (mine === 'Confirmed' || mine === 'Waitlist') type = 'joined';
    return {
      eventID: ev.eventID, name: ev.name, start: ev.eventStart, end: ev.eventEnd,
      location: ev.location, category: ev.category, status: ev.status,
      isMandatory: !!ev.isMandatory, started: now >= ev.eventStart, type: type
    };
  });

  return ok({ holidays: holidays, events: events, now: nowStr() });
};

/* 3.5 registerEvent (POST) —— 严格按契约顺序，命中即返回 */
ACTIONS.registerEvent = function (p) {
  var eventID = p.eventID ? String(p.eventID) : '';
  var userID = p.userID ? String(p.userID) : '';
  var confirm = p.confirm === true || String(p.confirm) === 'true';

  if (!eventID) fail('INVALID_PARAM', '缺少參數：eventID');
  if (!userID) fail('INVALID_PARAM', '缺少參數：userID');

  // 1. 活动存在且 Status=Active
  var ev = getEvent(eventID);
  if (!ev || ev.status !== 'Active') fail('NOT_FOUND', '活動不存在或已取消');

  // 用户必须存在（后续资格/写表都需要）
  var user = getUser(userID);
  if (!user) fail('NOT_AUTHORIZED', '未授權的操作（使用者不存在）');

  // 1.5 契约 8.1：报名是学生的行为，教师／管理员账号不需报名
  if (user.role !== 'Student') {
    fail('ROLE_NOT_ALLOWED', '只有學生可以報名活動（教師／管理員帳號不需報名）');
  }

  // 2. 资格校验
  var elig = checkEligibility(user, ev);
  if (!elig.eligible) fail('NOT_ELIGIBLE', '不符合報名資格（' + elig.reason + '）');

  // 3. 已报名且状态非 Cancelled
  if (activeRegOf(userID, eventID)) fail('ALREADY_REGISTERED', '已報名此活動');

  // 4. 报名窗口
  var now = nowStr();
  if (now < ev.regStart) fail('REG_CLOSED', '報名尚未開始');
  if (now > ev.regEnd) fail('REG_CLOSED', '報名已截止');

  // 5. 活动已开始
  if (now > ev.eventStart) fail('EVENT_STARTED', '活動已開始，無法報名');

  // 6. 撞期检查
  var conflicts = getConflicts(userID, ev);
  if (conflicts.length > 0 && confirm !== true) {
    fail('CONFLICT', '與已報名的活動撞期，請確認是否繼續報名', { conflicts: conflicts });
  }

  // 7. 名额：Confirmed 数 < MaxQuota（或 MaxQuota=0）→ Confirmed，否则 Waitlist
  var confirmedCount = countByStatus(eventID, 'Confirmed');
  var maxQuota = Number(ev.maxQuota);
  var status = (maxQuota === 0 || confirmedCount < maxQuota) ? 'Confirmed' : 'Waitlist';

  // 8. 写表（存在 Cancelled 旧记录则复用该行）
  var regTime = now;
  var reg = null;
  var cancelled = DATA.registrations.filter(function (r) {
    return r.eventID === eventID && r.userID === userID && r.status === 'Cancelled';
  })[0];

  if (cancelled) {
    cancelled.status = status;
    cancelled.regTime = regTime;
    cancelled.attended = 'No';
    reg = cancelled;
  } else {
    reg = {
      regID: newRegID(), eventID: eventID, userID: userID,
      status: status, attended: 'No', regTime: regTime
    };
    DATA.registrations.push(reg);
  }

  var data = {
    status: status,
    registration: {
      regID: reg.regID, eventID: reg.eventID, userID: reg.userID,
      status: reg.status, regTime: reg.regTime
    }
  };
  if (status === 'Waitlist') {
    return ok(data, { message: '名額已滿，已加入候補名單' });
  }
  return ok(data);
};

/* 3.6 cancelRegistration (POST) */
ACTIONS.cancelRegistration = function (p) {
  var eventID = p.eventID ? String(p.eventID) : '';
  var userID = p.userID ? String(p.userID) : '';
  if (!eventID) fail('INVALID_PARAM', '缺少參數：eventID');
  if (!userID) fail('INVALID_PARAM', '缺少參數：userID');

  var user = getUser(userID);
  if (!user) fail('NOT_AUTHORIZED', '未授權的操作（使用者不存在）');

  // 契约 8.1：報名／取消都只限學生（在活動存在、必須參加等檢查之前）
  if (user.role !== 'Student') {
    fail('ROLE_NOT_ALLOWED', '只有學生可以報名活動（教師／管理員帳號不需報名）');
  }

  var ev = getEvent(eventID);
  if (!ev) fail('NOT_FOUND', '活動不存在');

  // 契约 7.5：必须参加的活动不可取消（在未报名检查之前拦截）
  if (ev.isMandatory) {
    fail('MANDATORY_EVENT', '必須參加的活動不可取消報名，請聯絡負責老師');
  }

  var reg = activeRegOf(userID, eventID);
  if (!reg) fail('NOT_REGISTERED', '未報名此活動');

  var wasConfirmed = reg.status === 'Confirmed';
  reg.status = 'Cancelled';

  var promoted = null;
  if (wasConfirmed) {
    var waitlist = DATA.registrations.filter(function (r) {
      return r.eventID === eventID && r.status === 'Waitlist';
    }).sort(sortByRegTime);

    if (waitlist.length > 0) {
      var w = waitlist[0];
      w.status = 'Confirmed';
      var wu = getUser(w.userID);
      promoted = { userID: w.userID, name: wu ? wu.name : '' };
      // mock server 不發郵件，僅記錄日誌；GAS 端會用 MailApp.sendEmail 通知
      console.log('[cancel->promote] ' + eventID + ' 候補遞補：' + w.userID + ' (' + (wu ? wu.name : '') + ')');
    }
  }

  return ok({ promoted: promoted });
};

/* 3.7 manageEvent (POST) */
ACTIONS.manageEvent = function (p) {
  var operator = requireOperator(p.userID, ['Teacher', 'Admin'], '未授權的操作（只限老師或管理員）');
  var mode = String(p.mode == null ? '' : p.mode).toLowerCase();
  var payload = (p.event && typeof p.event === 'object') ? p.event : {};

  if (['create', 'update', 'cancel'].indexOf(mode) === -1) {
    fail('INVALID_PARAM', 'mode 必須為 create / update / cancel');
  }

  /* ---- cancel ---- */
  if (mode === 'cancel') {
    var eventID = payload.eventID || p.eventID;
    var ev = requireEvent(eventID);
    requireHostOrAdmin(operator, ev);
    ev.status = 'Cancelled';
    return ok({ eventID: ev.eventID });
  }

  /* ---- create / update 共用字段校验 ---- */
  var normalized = validateEventPayload(payload);
  var hostID;

  if (mode === 'create') {
    if (payload.hostID) {
      hostID = String(payload.hostID).trim();
      if (!getUser(hostID)) fail('VALIDATION_ERROR', 'HostID 不存在');
      // 契约 3.7：Admin 可指定主持人；Teacher 只能把自己设为主持人
      if (operator.role !== 'Admin' && hostID !== operator.userID) {
        fail('NOT_AUTHORIZED', '未授權的操作（老師只能將自己設為主持人）');
      }
    } else {
      // HostID 默认 = 操作者
      hostID = operator.userID;
    }
    normalized.hostID = hostID;
    normalized.eventID = generateEventID(normalized.eventStart);
    normalized.status = 'Active';
    normalized.createdAt = nowStr();
    normalized.description = payload.description == null ? '' : String(payload.description);
    DATA.events.push(normalized);

    // 契约 7.4：必须参加 → 自动为所有符合资格且尚无有效报名的学生建 Confirmed
    var autoEnrolled = normalized.isMandatory ? autoEnrollMandatory(normalized) : 0;
    return ok({ eventID: normalized.eventID, autoEnrolled: autoEnrolled });
  }

  /* ---- update ---- */
  var updateID = payload.eventID || p.eventID;
  var old = requireEvent(updateID);
  requireHostOrAdmin(operator, old);

  if (payload.hostID) {
    hostID = String(payload.hostID).trim();
    if (!getUser(hostID)) fail('VALIDATION_ERROR', 'HostID 不存在');
    if (operator.role !== 'Admin' && hostID !== operator.userID) {
      fail('NOT_AUTHORIZED', '未授權的操作（老師只能將自己設為主持人）');
    }
  } else {
    hostID = old.hostID;
  }

  normalized.hostID = hostID;
  normalized.eventID = old.eventID;
  normalized.status = old.status;          // 更新不改变状态（取消用 cancel 模式）
  normalized.createdAt = old.createdAt;
  normalized.description = payload.description == null
    ? (old.description || '')
    : String(payload.description);

  Object.keys(normalized).forEach(function (k) { old[k] = normalized[k]; });

  // 契约 7.4：更新为必须参加时也补齐自动报名（已报名的不会重复）
  var autoEnrolled = old.isMandatory ? autoEnrollMandatory(old) : 0;
  return ok({ eventID: old.eventID, autoEnrolled: autoEnrolled });
};

/**
 * 契约 7.4：为「必须参加」的活动自动报名。
 * 条件：role === 'Student'、符合资格、尚无有效报名（非 Cancelled）。
 * 已存在 Cancelled 旧记录时复用该行，否则新增；RegTime = 当前时间、Attended = No。
 * @return {number} 新建/复用的报名数
 */
function autoEnrollMandatory(ev) {
  var now = nowStr();
  var count = 0;
  DATA.users.forEach(function (u) {
    if (u.role !== 'Student') return;
    if (!checkEligibility(u, ev).eligible) return;
    if (activeRegOf(u.userID, ev.eventID)) return;

    var cancelled = DATA.registrations.filter(function (r) {
      return r.eventID === ev.eventID && r.userID === u.userID && r.status === 'Cancelled';
    })[0];

    if (cancelled) {
      cancelled.status = 'Confirmed';
      cancelled.attended = 'No';
      cancelled.regTime = now;
    } else {
      DATA.registrations.push({
        regID: newRegID(), eventID: ev.eventID, userID: u.userID,
        status: 'Confirmed', attended: 'No', regTime: now
      });
    }
    count++;
  });
  return count;
}

/** manageEvent 字段校验（契约 3.7） */
function validateEventPayload(payload) {
  function str(v) { return v == null ? '' : String(v).trim(); }

  var name = str(payload.name);
  if (!name) fail('VALIDATION_ERROR', 'Name 必填');
  var location = str(payload.location);
  if (!location) fail('VALIDATION_ERROR', 'Location 必填');

  var regStart = str(payload.regStart);
  if (!regStart) fail('VALIDATION_ERROR', 'RegStart 必填');
  if (!isValidDateTime(regStart)) fail('VALIDATION_ERROR', 'RegStart 格式錯誤（需 YYYY-MM-DD HH:mm）');
  var regEnd = str(payload.regEnd);
  if (!regEnd) fail('VALIDATION_ERROR', 'RegEnd 必填');
  if (!isValidDateTime(regEnd)) fail('VALIDATION_ERROR', 'RegEnd 格式錯誤（需 YYYY-MM-DD HH:mm）');
  var eventStart = str(payload.eventStart);
  if (!eventStart) fail('VALIDATION_ERROR', 'EventStart 必填');
  if (!isValidDateTime(eventStart)) fail('VALIDATION_ERROR', 'EventStart 格式錯誤（需 YYYY-MM-DD HH:mm）');
  var eventEnd = str(payload.eventEnd);
  if (!eventEnd) fail('VALIDATION_ERROR', 'EventEnd 必填');
  if (!isValidDateTime(eventEnd)) fail('VALIDATION_ERROR', 'EventEnd 格式錯誤（需 YYYY-MM-DD HH:mm）');

  if (!(regStart < regEnd)) fail('VALIDATION_ERROR', 'RegEnd 必須晚於 RegStart');
  if (!(regEnd < eventStart)) fail('VALIDATION_ERROR', 'EventStart 必須晚於 RegEnd');
  if (!(eventStart < eventEnd)) fail('VALIDATION_ERROR', 'EventEnd 必須晚於 EventStart');

  var maxQuotaRaw = payload.maxQuota;
  var maxQuota = 0;
  if (maxQuotaRaw !== undefined && maxQuotaRaw !== null && str(maxQuotaRaw) !== '') {
    var s = str(maxQuotaRaw);
    if (!/^\d+$/.test(s)) fail('VALIDATION_ERROR', 'MaxQuota 必須為 ≥0 的整數');
    maxQuota = parseInt(s, 10);
  }

  return {
    name: name,
    category: str(payload.category) || '其他',
    location: location,
    regStart: regStart,
    regEnd: regEnd,
    eventStart: eventStart,
    eventEnd: eventEnd,
    // 契约 7.2：资格字段白名单校验（空 / ALL / 逗号分隔白名单值）
    eligibleClasses: validateOptionList(payload.eligibleClasses, CLASS_OPTIONS, '允許班級'),
    eligibleClubs: validateOptionList(payload.eligibleClubs, CLUB_OPTIONS, '允許學會'),
    eligibleGrades: validateOptionList(payload.eligibleGrades, GRADE_OPTIONS, '允許年級'),
    requireOfficer: payload.requireOfficer === true || String(payload.requireOfficer) === 'true' || String(payload.requireOfficer).toUpperCase() === 'TRUE',
    maxQuota: maxQuota,
    description: str(payload.description),
    // 契约 7.4：必须参加属性（缺省 false）
    isMandatory: boolParam(payload.isMandatory)
  };
}

/* v1.2 8.2 previewEligibility (GET) —— 资格 chips 预览 */
ACTIONS.previewEligibility = function (p) {
  requireOperator(p.userID, ['Teacher', 'Admin'], '未授權的操作（只限老師或管理員）');

  // 白名单校验同 manageEvent（契约 7.2 / 8.2），非法值 → VALIDATION_ERROR
  var classes = validateOptionList(p.classes, CLASS_OPTIONS, '允許班級');
  var grades = validateOptionList(p.grades, GRADE_OPTIONS, '允許年級');
  var clubs = validateOptionList(p.clubs, CLUB_OPTIONS, '允許學會');
  var requireOfficer = boolParam(p.requireOfficer);

  // 把「条件」当成虚拟活动，直接复用 checkEligibility 的 AND/OR 语义
  var filterEvent = {
    eligibleClasses: classes,
    eligibleGrades: grades,
    eligibleClubs: clubs,
    requireOfficer: requireOfficer
  };

  var students = [];
  var count = 0;
  DATA.users.forEach(function (u) {
    if (u.role !== 'Student') return;
    if (!checkEligibility(u, filterEvent).eligible) return;
    count++;
    if (students.length < 20) {
      students.push({
        userID: u.userID,
        name: u.name,
        className: u.class,
        grade: u.grade,
        clubs: splitList(u.club)
      });
    }
  });

  return ok({
    count: count,
    students: students,
    rule: {
      classes: previewRuleValue(classes),
      grades: previewRuleValue(grades),
      clubs: previewRuleValue(clubs),
      requireOfficer: requireOfficer
    },
    text: '符合條件學生共 ' + count + ' 人'
  });
};

/* 3.8 getParticipantList (GET) */
ACTIONS.getParticipantList = function (p) {
  var operator = requireOperator(p.userID, ['Teacher', 'Admin'], '未授權的操作（只限老師或管理員）');
  var ev = requireEvent(p.eventID);
  requireHostOrAdmin(operator, ev);

  function info(r) {
    var u = getUser(r.userID);
    return {
      regID: r.regID, userID: r.userID,
      name: u ? u.name : '', class: u ? u.class : '', grade: u ? u.grade : '',
      regTime: r.regTime
    };
  }

  var confirmed = DATA.registrations.filter(function (r) {
    return r.eventID === ev.eventID && r.status === 'Confirmed';
  }).sort(sortByRegTime).map(function (r) {
    var item = info(r);
    item.attended = r.attended || 'No';
    return item;
  });

  var waitlist = DATA.registrations.filter(function (r) {
    return r.eventID === ev.eventID && r.status === 'Waitlist';
  }).sort(sortByRegTime).map(info);

  return ok({ event: buildEventView(ev, operator.userID), confirmed: confirmed, waitlist: waitlist });
};

/* 3.9 markAttendance (POST) */
ACTIONS.markAttendance = function (p) {
  var operator = requireOperator(p.userID, ['Teacher', 'Admin'], '未授權的操作（只限老師或管理員）');
  var eventID = p.eventID ? String(p.eventID) : '';
  if (!eventID) fail('INVALID_PARAM', '缺少參數：eventID');

  // 契约 7.6：活動必須存在且為 Active（已取消的活動不能點名）
  var ev = getEvent(eventID);
  if (!ev || ev.status !== 'Active') fail('NOT_FOUND', '活動不存在或已取消');
  requireHostOrAdmin(operator, ev);

  // 契约 7.6：活動尚未開始不能點名
  if (nowStr() < ev.eventStart) fail('EVENT_NOT_STARTED', '活動尚未開始，不能點名');

  var targetUserID = p.targetUserID ? String(p.targetUserID) : '';
  if (!targetUserID) fail('INVALID_PARAM', '缺少參數：targetUserID');

  var attended = p.attended == null || p.attended === '' ? 'Yes' : String(p.attended);
  if (attended !== 'Yes' && attended !== 'No') {
    fail('VALIDATION_ERROR', 'attended 只能為 Yes 或 No');
  }

  var reg = DATA.registrations.filter(function (r) {
    return r.eventID === ev.eventID && r.userID === targetUserID && r.status === 'Confirmed';
  })[0];
  if (!reg) fail('NOT_REGISTERED', '該用戶未報名此活動（或非 Confirmed）');

  reg.attended = attended;
  return ok({ eventID: ev.eventID, targetUserID: targetUserID, attended: attended });
};

/* =============================================================================
 * 3.10b exportReport（v1.8）— 匯出 CSV（出席名單／活動統計）
 * =========================================================================== */

function csvCell(v) {
  var s = v === null || v === undefined ? '' : String(v);
  if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function toCsv(rows) {
  return rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
}

ACTIONS.exportReport = function (p) {
  var operator = requireOperator(p.userID, ['Teacher', 'Admin'], '未授權的操作（只限老師或管理員）');
  var type = String(p.type == null ? '' : p.type).trim().toLowerCase() || 'participants';
  var now = nowStr();
  var stamp = now.slice(0, 10).replace(/-/g, '');
  var rows = [];
  var filename = '';

  if (type === 'participants') {
    var ev = requireEvent(p.eventID);
    requireHostOrAdmin(operator, ev);
    var list = DATA.registrations.filter(function (r) {
      return r.eventID === ev.eventID && r.status !== 'Cancelled';
    }).sort(sortByRegTime);
    rows.push(['學號', '姓名', '班別', '年級', '狀態', '出席狀態', '報名時間']);
    list.forEach(function (r) {
      var u = getUser(r.userID) || {};
      rows.push([r.userID, u.name || '', u.class || '', u.grade || '',
        r.status === 'Waitlist' ? '候補' : '確認',
        r.attended === 'Yes' ? '已出席' : '未出席', r.regTime || '']);
    });
    if (list.length === 0) rows.push(['（沒有報名者）', '', '', '', '', '', '']);
    filename = ev.eventID + '_出席名單_' + stamp + '.csv';
  } else if (type === 'events') {
    rows.push(['活動編號', '名稱', '類別', '地點', '活動開始', '活動結束', '名額', '已確認', '候補', '已出席', '出席率']);
    DATA.events.filter(function (e) { return e.status === 'Active'; })
      .sort(function (a, b) { return a.eventStart < b.eventStart ? -1 : 1; })
      .forEach(function (e) {
        var regs = DATA.registrations.filter(function (r) {
          return r.eventID === e.eventID && r.status !== 'Cancelled';
        });
        var confirmed = regs.filter(function (r) { return r.status === 'Confirmed'; });
        var attended = confirmed.filter(function (r) { return r.attended === 'Yes'; });
        var rate = confirmed.length ? Math.round(attended.length / confirmed.length * 1000) / 10 : null;
        rows.push([e.eventID, e.name, e.category, e.location, e.eventStart, e.eventEnd,
          e.maxQuota > 0 ? e.maxQuota : '不限', confirmed.length,
          regs.length - confirmed.length, attended.length, rate === null ? '—' : rate + '%']);
      });
    filename = '活動統計_' + stamp + '.csv';
  } else {
    fail('INVALID_PARAM', 'type 只接受 participants 或 events');
  }

  var csv = toCsv(rows);
  return ok({
    filename: filename,
    mime: 'text/csv;charset=utf-8',
    rows: Math.max(0, rows.length - 1),
    bytes: csv.length,
    csv: csv,
    generatedAt: now
  });
};

/* =============================================================================
 * 3.10c notifyParents（v1.8）— 家長通知示範接口（只查詢與組裝，不實際發送）
 * =========================================================================== */

/* v1.11：Parents「工作表」資料列（StudentID, ParentName, ParentEmail, ParentPhone）
 * 由 createSeedData() 產生、__reset 重建，等同 GAS 中名為 Parents 的工作表。 */
function seedParents() {
  return [
    { studentID: 'S2201', parentName: '王先生', parentEmail: 'parent.s2201@school.edu.hk', parentPhone: '9123 4567' },
    { studentID: 'S2202', parentName: '李女士', parentEmail: 'parent.s2202@school.edu.hk', parentPhone: '9234 5678' },
    { studentID: 'S2203', parentName: '張先生', parentEmail: 'parent.s2203@school.edu.hk', parentPhone: '9345 6789' },
    { studentID: 'S2204', parentName: '陳女士', parentEmail: 'parent.s2204@school.edu.hk', parentPhone: '9456 7890' },
    { studentID: 'S2205', parentName: '林先生', parentEmail: 'parent.s2205@school.edu.hk', parentPhone: '9567 8901' }
  ];
}

/** 讀 Parents 工作表並轉成 map（與 GAS readParents_() 行為一致） */
function readParentsMap() {
  var out = {};
  (DATA.parents || []).forEach(function (r) {
    var id = String(r.studentID || '').trim().toUpperCase();
    if (!id) return;
    out[id] = {
      parentName: String(r.parentName || '').trim(),
      email: String(r.parentEmail || '').trim(),
      phone: String(r.parentPhone || '').trim()
    };
  });
  return out;
}

function maskPhone(h) {
  var digits = String(h || '').replace(/\D/g, '');
  if (digits.length < 4) return '****';
  return '****' + digits.slice(-4);
}

ACTIONS.notifyParents = function (p) {
  var operator = requireOperator(p.userID, ['Teacher', 'Admin'], '未授權的操作（只限老師或管理員）');
  var ev = requireEvent(p.eventID);
  requireHostOrAdmin(operator, ev);

  var channel = String(p.channel == null ? '' : p.channel).trim().toLowerCase() || 'both';
  if (['email', 'sms', 'both'].indexOf(channel) < 0) {
    fail('VALIDATION_ERROR', 'channel 只接受 email、sms 或 both');
  }

  var confirmed = DATA.registrations.filter(function (r) {
    return r.eventID === ev.eventID && r.status === 'Confirmed';
  }).sort(sortByRegTime);

  var parentMap = readParentsMap();
  var parentsCount = Object.keys(parentMap).length;
  var recipients = confirmed.map(function (r) {
    var u = getUser(r.userID) || {};
    var par = parentMap[r.userID] || { parentName: '（未登記）', email: '', phone: '' };
    return {
      userID: r.userID,
      studentName: u.name || '',
      parentName: par.parentName,
      email: channel === 'sms' ? '' : par.email,
      phone: channel === 'email' ? '' : maskPhone(par.phone),
      channel: channel
    };
  });

  var names = confirmed.map(function (r) { var u = getUser(r.userID); return u ? u.name : r.userID; });
  var title = '【活動通知】' + ev.name + '（' + ev.eventStart + '）';
  var body = '貴子女' + (names.length === 1 ? names[0] : '（共 ' + names.length + ' 人）') +
    '已報名「' + ev.name + '」，活動時間為 ' + ev.eventStart + ' 至 ' + ev.eventEnd +
    '，地點：' + ev.location + '。如未能出席請於活動前通知負責老師。';

  var sqlStatement = "EXEC sp_get_parent_contacts @EventID = '" + ev.eventID +
    "', @Channel = '" + channel + "';";

  return ok({
    mode: 'demo',
    channel: channel,
    event: { eventID: ev.eventID, name: ev.name, eventStart: ev.eventStart, eventEnd: ev.eventEnd, location: ev.location },
    template: { title: title, body: body },
    recipients: recipients,
    source: parentsCount > 0 ? 'Parents' : 'fallback',
    parentsCount: parentsCount,
    sql: {
      dialect: 'T-SQL',
      procedure: 'sp_get_parent_contacts',
      statement: sqlStatement,
      note: '正式環境由學校資料庫以 StudentID JOIN 家長聯絡表取得；本示範改讀 Parents 工作表（第 5 張表）。'
    },
    log: {
      table: 'NotificationLog',
      statement: "INSERT INTO NotificationLog (EventID, UserID, Channel, SentAt, Status) VALUES (...);"
    },
    sent: false,
    note: '示範模式：只查詢與組裝訊息，未實際發送。家長資料來源：' + (parentsCount > 0 ? 'Parents 工作表（' + parentsCount + ' 筆）' : '合成資料（Parents 工作表為空）') + '；正式發送由 06_Triggers.gs 或學校通訊閘道處理。'
  });
};

/* =============================================================================
 * v1.14 未出席管理（契约第十八节）
 * =========================================================================== */

var ABSENCE_STATUSES = ['待跟進', '已通知', '請假', '豁免'];

/** 未出席定義：Confirmed 且 Attended != Yes；可排除已請假／已豁免 */
function absentRegsFor(eventID, excludeFollowUps) {
  return DATA.registrations.filter(function (r) {
    if (r.eventID !== eventID) return false;
    if (r.status !== 'Confirmed') return false;
    if (r.attended === 'Yes') return false;
    if (excludeFollowUps && excludeFollowUps.indexOf(r.followUp || '') >= 0) return false;
    return true;
  }).sort(sortByRegTime);
}

function parentOf(userID) {
  var map = readParentsMap();
  return map[userID] || { parentName: '（未登記）', email: '', phone: '' };
}

function buildAbsentee(r, ev) {
  var u = getUser(r.userID) || {};
  var par = parentOf(r.userID);
  return {
    userID: r.userID,
    studentName: u.name || '',
    class: u.class || '',
    grade: u.grade || '',
    eventID: ev.eventID,
    eventName: ev.name,
    eventEnd: ev.eventEnd,
    attended: r.attended || 'No',
    followUp: r.followUp || '待跟進',
    followUpNote: r.followUpNote || '',
    notifiedAt: r.notifiedAt || '',
    parentName: par.parentName,
    parentEmail: par.email,
    parentPhone: maskPhone(par.phone)
  };
}

function absenceSqlPreview_(ev) {
  return {
    dialect: 'T-SQL',
    procedure: 'sp_get_absentees',
    statement: "EXEC sp_get_absentees @EventID = '" + ev.eventID + "';",
    deliveryProcedure: 'sp_send_absence_notice',
    deliveryStatement: "EXEC sp_send_absence_notice @EventID = '" + ev.eventID + "', @Channel = 'both';",
    logStatement: "INSERT INTO NotificationLog (LogID, EventID, UserID, Target, Channel, SentAt, Status, Note) VALUES (...);",
    note: '正式環境由學校 SQL Server 以 StudentID／EventID 取未出席名單與家長聯絡資料，再由學校通訊閘道發送；本機示範以記憶體資料模擬。'
  };
}

/* 18.1 getAbsenceList (GET)：老師看自己負責的已結束活動，管理員看全部 */
ACTIONS.getAbsenceList = function (p) {
  var operator = requireOperator(p.userID, ['Teacher', 'Admin'], '未授權的操作（只限老師或管理員）');
  var now = nowStr();

  if (p.eventID) {
    var ev = requireEvent(p.eventID);
    requireHostOrAdmin(operator, ev);
    if (String(ev.eventEnd) > now) {
      fail('EVENT_NOT_ENDED', '活動尚未結束，無法進行未出席跟進');
    }
    var absent = absentRegsFor(ev.eventID).map(function (r) { return buildAbsentee(r, ev); });
    var logs = (DATA.notifications || []).filter(function (l) { return l.eventID === ev.eventID; });
    return ok({
      now: now,
      event: { eventID: ev.eventID, name: ev.name, eventStart: ev.eventStart, eventEnd: ev.eventEnd, location: ev.location },
      summary: {
        absent: absent.length,
        notified: absent.filter(function (a) { return a.followUp === '已通知'; }).length,
        pending: absent.filter(function (a) { return a.followUp === '待跟進'; }).length,
        leave: absent.filter(function (a) { return a.followUp === '請假'; }).length,
        exempt: absent.filter(function (a) { return a.followUp === '豁免'; }).length,
        logCount: logs.length
      },
      absentees: absent,
      log: logs.slice().sort(function (a, b) { return String(b.sentAt).localeCompare(String(a.sentAt)); }),
      sql: absenceSqlPreview_(ev),
      statusOptions: ABSENCE_STATUSES
    });
  }

  var ended = DATA.events.filter(function (ev) {
    if (ev.status !== 'Active') return false;
    if (!ev.eventEnd || String(ev.eventEnd) > now) return false;
    if (operator.role !== 'Admin') return ev.hostID === operator.userID;
    return true;
  }).sort(function (a, b) { return String(b.eventEnd).localeCompare(String(a.eventEnd)); });

  var rows = ended.map(function (ev) {
    var absent = absentRegsFor(ev.eventID);
    var done = absent.filter(function (r) { return r.followUp === '已通知'; }).length;
    return {
      eventID: ev.eventID, name: ev.name, eventStart: ev.eventStart, eventEnd: ev.eventEnd, location: ev.location,
      absent: absent.length, notified: done,
      pending: absent.filter(function (r) { return (r.followUp || '待跟進') === '待跟進'; }).length
    };
  });

  return ok({
    now: now,
    events: rows,
    summary: {
      endedEvents: rows.length,
      absentTotal: rows.reduce(function (s, r) { return s + r.absent; }, 0),
      notifiedTotal: rows.reduce(function (s, r) { return s + r.notified; }, 0)
    }
  });
};

/* 18.2 notifyAbsentees (POST)：模擬發送「學生 Email ＋ 家長 Email／SMS」雙重通知 */
ACTIONS.notifyAbsentees = function (p) {
  var operator = requireOperator(p.userID, ['Teacher', 'Admin'], '未授權的操作（只限老師或管理員）');
  var ev = requireEvent(p.eventID);
  requireHostOrAdmin(operator, ev);
  var now = nowStr();
  if (String(ev.eventEnd) > now) fail('EVENT_NOT_ENDED', '活動尚未結束，無法通知未出席者');

  var channel = String(p.channel == null ? '' : p.channel).trim().toLowerCase() || 'both';
  if (['email', 'sms', 'both'].indexOf(channel) < 0) fail('VALIDATION_ERROR', 'channel 只接受 email、sms 或 both');

  // v1.14：預設不重複通知「已通知」者；resend=true 可強制重寄
  var resend = p.resend === true || p.resend === 'true' || p.resend === 1 || p.resend === '1';
  var exclude = resend ? ['請假', '豁免'] : ['已通知', '請假', '豁免'];
  var absent = absentRegsFor(ev.eventID, exclude);
  if (absent.length === 0) {
    fail('NOTHING_TO_NOTIFY', resend
      ? '沒有需要通知的未出席者（已請假／已豁免者不列入）'
      : '沒有需要通知的未出席者（已請假／已豁免／已通知者不列入，如需重寄請加 resend=true）');
  }

  var stamp = now;
  var deliveries = [];
  var notified = [];

  absent.forEach(function (r) {
    var u = getUser(r.userID) || {};
    var par = parentOf(r.userID);
    var label = (u.name || r.userID) + '（' + (u.class || '') + '）';
    var body = '【未出席通知】' + (u.name || r.userID) + ' 於 ' + ev.eventStart + ' 至 ' + ev.eventEnd +
      ' 的「' + ev.name + '」未有出席紀錄。如屬請假或特殊情況，請於 3 個工作天內回覆負責老師（' + ev.hostID + '）。';

    if (channel === 'email' || channel === 'both') {
      deliveries.push({ userID: r.userID, target: 'Student', channel: 'Email', to: u.email || '', subject: '【未出席通知】' + ev.name, body: body });
      deliveries.push({ userID: r.userID, target: 'Parent', channel: 'Email', to: par.email || '', subject: '【未出席通知】' + ev.name, body: body });
    }
    if (channel === 'sms' || channel === 'both') {
      deliveries.push({ userID: r.userID, target: 'Parent', channel: 'SMS', to: maskPhone(par.phone), subject: '', body: body });
    }

    var logRows = deliveries.filter(function (d) { return d.userID === r.userID; }).map(function (d) {
      return { logID: 'N' + Date.now().toString().slice(-8) + Math.random().toString(36).slice(2, 6).toUpperCase(), eventID: ev.eventID, userID: r.userID, target: d.target, channel: d.channel, sentAt: stamp, status: 'Sent', note: '示範模式（未實際送出）' };
    });
    (DATA.notifications || (DATA.notifications = [])).push.apply(DATA.notifications, logRows);
    r.followUp = '已通知';
    r.notifiedAt = stamp;
    r.followUpNote = r.followUpNote || ('已發送 ' + channel + '（學生＋家長）');
    notified.push({ userID: r.userID, name: u.name || '', class: u.class || '', parentName: par.parentName, parentEmail: par.email, parentPhone: maskPhone(par.phone), label: label });
  });

  return ok({
    mode: 'demo',
    channel: channel,
    event: { eventID: ev.eventID, name: ev.name, eventEnd: ev.eventEnd },
    summary: { absent: absent.length, notifiedUsers: notified.length, deliveries: deliveries.length, logRows: DATA.notifications.length },
    notified: notified,
    deliveries: deliveries,
    sql: absenceSqlPreview_(ev),
    note: '示範模式：只組裝訊息與寫入 NotificationLog，不實際發送 Email／SMS。正式發送由 06_Triggers.gs 的送信函式或學校通訊閘道處理。'
  });
};

/* 18.3 setAbsenceFollowUp (POST)：更新跟進狀態與備註 */
ACTIONS.setAbsenceFollowUp = function (p) {
  var operator = requireOperator(p.userID, ['Teacher', 'Admin'], '未授權的操作（只限老師或管理員）');
  var ev = requireEvent(p.eventID);
  requireHostOrAdmin(operator, ev);
  var userID = String(p.targetUserID == null ? '' : p.targetUserID).trim();
  if (!userID) fail('INVALID_PARAM', '缺少參數：targetUserID');
  var status = String(p.status == null ? '' : p.status).trim();
  if (ABSENCE_STATUSES.indexOf(status) < 0) fail('VALIDATION_ERROR', 'status 只接受：' + ABSENCE_STATUSES.join('、'));
  var reg = DATA.registrations.filter(function (r) {
    return r.eventID === ev.eventID && r.userID === userID && r.status === 'Confirmed';
  })[0];
  if (!reg) fail('NOT_FOUND', '找不到此活動的報名紀錄');
  reg.followUp = status;
  reg.followUpNote = String(p.note == null ? '' : p.note).trim();
  return ok({ eventID: ev.eventID, userID: userID, followUp: reg.followUp, followUpNote: reg.followUpNote });
};

/* 3.10 getDashboardStats (GET) */
ACTIONS.getDashboardStats = function (p) {
  /* v1.8：與 GAS 同步，統計只限教師／管理員 */
  requireOperator(p.userID, ['Teacher', 'Admin'], '未授權的操作（只限老師或管理員）');
  var events = DATA.events;
  var regs = DATA.registrations;
  var now = nowStr();

  var activeEventList = events.filter(function (e) { return e.status === 'Active'; });
  var startedEvents = 0;
  var startedEventNames = [];
  activeEventList.forEach(function (e) {
    if (e.eventStart <= now) {
      startedEvents++;
      startedEventNames.push(e.name);
    }
  });
  var pendingEvents = activeEventList.length - startedEvents;

  var confirmed = regs.filter(function (r) { return r.status === 'Confirmed'; });
  var attendedCount = regs.filter(function (r) { return r.status === 'Confirmed' && r.attended === 'Yes'; }).length;

  // 契约 7.7：出席率分母只算「已开始的 Active 活动」的 Confirmed
  var startedConfirmed = 0;
  var startedAttended = 0;
  confirmed.forEach(function (r) {
    var ev = getEvent(r.eventID);
    if (!ev || ev.status !== 'Active' || ev.eventStart > now) return;
    startedConfirmed++;
    if (r.attended === 'Yes') startedAttended++;
  });

  var totals = {
    events: events.length,
    activeEvents: activeEventList.length,
    startedEvents: startedEvents,
    pendingEvents: pendingEvents,
    registrations: regs.length,
    confirmed: confirmed.length,
    attended: attendedCount,
    attendanceRate: startedConfirmed > 0 ? Math.round((startedAttended / startedConfirmed) * 1000) / 10 : 0,
    users: DATA.users.length,
    students: DATA.users.filter(function (u) { return u.role === 'Student'; }).length,
    // 契约 8.3：只计「已开始的 Active 活动」的 Confirmed，供前端出席情况饼图
    attendance: {
      scope: 'started',
      eventCount: startedEvents,
      eventNames: startedEventNames,
      confirmed: startedConfirmed,
      attended: startedAttended,
      absent: startedConfirmed - startedAttended,
      rate: startedConfirmed > 0 ? Math.round((startedAttended / startedConfirmed) * 1000) / 10 : 0
    }
  };

  // byClass：按学生班级统计参与人次（非 Cancelled 报名）
  var classMap = {};
  regs.forEach(function (r) {
    if (r.status === 'Cancelled') return;
    var u = getUser(r.userID);
    if (!u || u.role !== 'Student' || !u.class) return;
    classMap[u.class] = (classMap[u.class] || 0) + 1;
  });
  var byClass = Object.keys(classMap).sort().map(function (c) {
    return { class: c, count: classMap[c] };
  });

  // byGrade（v1.15）：各年级参与人数与出席率
  var gradeOrder = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'];
  var gradeMap = {};
  DATA.users.forEach(function (u) {
    if (u.role !== 'Student' || !u.grade) return;
    if (!gradeMap[u.grade]) {
      gradeMap[u.grade] = {
        students: 0, participants: {}, confirmed: 0, attended: 0,
        startedConfirmed: 0, startedAttended: 0
      };
    }
    gradeMap[u.grade].students++;
  });
  regs.forEach(function (r) {
    if (r.status !== 'Confirmed') return;
    var u = getUser(r.userID);
    if (!u || u.role !== 'Student' || !u.grade) return;
    var gm = gradeMap[u.grade];
    if (!gm) return;
    gm.confirmed++;
    gm.participants[r.userID] = true;
    var ev = getEvent(r.eventID);
    var started = !!(ev && ev.status === 'Active' && ev.eventStart <= now);
    if (r.attended === 'Yes') gm.attended++;
    if (started) {
      gm.startedConfirmed++;
      if (r.attended === 'Yes') gm.startedAttended++;
    }
  });
  var gradeKeys = gradeOrder.slice();
  Object.keys(gradeMap).forEach(function (g) {
    if (gradeKeys.indexOf(g) < 0) gradeKeys.push(g);
  });
  var byGrade = gradeKeys.map(function (g) {
    var m = gradeMap[g] || {
      students: 0, participants: {}, confirmed: 0, attended: 0,
      startedConfirmed: 0, startedAttended: 0
    };
    var part = Object.keys(m.participants).length;
    return {
      grade: g,
      students: m.students,
      participants: part,
      registrations: m.confirmed,
      attended: m.attended,
      startedConfirmed: m.startedConfirmed,
      participationRate: m.students > 0 ? Math.round((part / m.students) * 1000) / 10 : 0,
      attendanceRate: m.startedConfirmed > 0
        ? Math.round((m.startedAttended / m.startedConfirmed) * 1000) / 10
        : 0
    };
  });

  // byCategory：count=活动数，registrations=非 Cancelled 报名数
  var catMap = {};
  events.forEach(function (e) {
    var c = e.category || '其他';
    if (!catMap[c]) catMap[c] = { count: 0, registrations: 0 };
    catMap[c].count++;
  });
  regs.forEach(function (r) {
    if (r.status === 'Cancelled') return;
    var e = getEvent(r.eventID);
    if (!e) return;
    var c = e.category || '其他';
    if (!catMap[c]) catMap[c] = { count: 0, registrations: 0 };
    catMap[c].registrations++;
  });
  var byCategory = Object.keys(catMap).map(function (c) {
    return { category: c, count: catMap[c].count, registrations: catMap[c].registrations };
  }).sort(function (a, b) {
    if (a.count !== b.count) return b.count - a.count;
    return a.category < b.category ? -1 : 1;
  });

  // byEvent
  var byEvent = events.slice().sort(function (a, b) {
    if (a.eventStart !== b.eventStart) return a.eventStart < b.eventStart ? -1 : 1;
    return a.eventID < b.eventID ? -1 : 1;
  }).map(function (e) {
    var er = regsOfEvent(e.eventID);
    var confirmedCount = er.filter(function (r) { return r.status === 'Confirmed'; }).length;
    var attendedOfEvent = er.filter(function (r) { return r.status === 'Confirmed' && r.attended === 'Yes'; }).length;
    var started = now >= e.eventStart;
    return {
      eventID: e.eventID,
      name: e.name,
      confirmed: confirmedCount,
      waitlist: er.filter(function (r) { return r.status === 'Waitlist'; }).length,
      attended: attendedOfEvent,
      started: started,
      isMandatory: !!e.isMandatory,
      attendanceRate: started
        ? (confirmedCount > 0 ? Math.round((attendedOfEvent / confirmedCount) * 1000) / 10 : 0)
        : null
    };
  });

  return ok({
    totals: totals,
    byClass: byClass,
    byGrade: byGrade,
    byCategory: byCategory,
    byEvent: byEvent
  });
};

/* 3.11 getUsers (GET) —— 仅 Admin */
ACTIONS.getUsers = function (p) {
  requireOperator(p.userID, ['Admin'], '未授權的操作（只限管理員）');
  var users = DATA.users.map(userPublic);
  return ok({ users: users });
};

/* 3.12 updateUserRole (POST) —— 仅 Admin */
ACTIONS.updateUserRole = function (p) {
  requireOperator(p.userID, ['Admin'], '未授權的操作（只限管理員）');

  var targetUserID = p.targetUserID ? String(p.targetUserID) : '';
  if (!targetUserID) fail('INVALID_PARAM', '缺少參數：targetUserID');
  var role = String(p.role == null ? '' : p.role).trim();
  if (['Student', 'Teacher', 'Admin'].indexOf(role) === -1) {
    fail('VALIDATION_ERROR', 'role 必須為 Student / Teacher / Admin');
  }
  var target = getUser(targetUserID);
  if (!target) fail('NOT_FOUND', '使用者不存在');

  target.role = role;
  return ok({ userID: target.userID, role: target.role });
};

/* 3.13 health (GET) */
ACTIONS.health = function () {
  return ok({ ok: true, time: nowStr(), version: VERSION });
};

/* =============================================================================
 * v1.9 帳號管理（對應 2-backend/09_Account.gs）
 * =========================================================================== */

function schoolStudent(studentNo) {
  var no = String(studentNo == null ? '' : studentNo).trim();
  for (var i = 0; i < SCHOOL_STUDENTS.length; i++) {
    if (SCHOOL_STUDENTS[i].studentNo === no) return SCHOOL_STUDENTS[i];
  }
  return null;
}

function defaultPasswordFromBirthday(birthday) {
  return 'pw' + String(birthday || '').replace(/[^0-9]/g, '');
}

function maskEmail(email) {
  var s = String(email || '');
  var at = s.indexOf('@');
  if (at <= 0) return '（未設定）';
  return s.slice(0, 1) + '****@' + s.slice(at + 1);
}

function generateResetCode() {
  return ('000000' + Math.floor(Math.random() * 1000000)).slice(-6);
}

/* createUser (POST) —— 仅 Admin，資料以「學校 SQL」為準 */
ACTIONS.createUser = function (p) {
  requireOperator(p.userID, ['Admin'], '未授權的操作（只限管理員）');

  var studentNo = String(p.studentNo == null ? '' : p.studentNo).trim().replace(/^[Ss]/, '');
  if (!studentNo) fail('INVALID_PARAM', '缺少參數：studentNo');
  if (!/^[0-9]{4}$/.test(studentNo)) fail('VALIDATION_ERROR', '學生編號格式應為 4 位數字（例：2206）');

  var role = String(p.role == null ? 'Student' : p.role).trim() || 'Student';
  if (['Student', 'Teacher', 'Admin'].indexOf(role) === -1) {
    fail('VALIDATION_ERROR', 'role 必須為 Student / Teacher / Admin');
  }

  var school = schoolStudent(studentNo);
  if (!school) {
    fail('NOT_FOUND', '學校資料庫查無此學生編號：' + studentNo + '（請確認學生編號或改為手動建立）', {
      sql: { statement: "EXEC sp_get_student_profile @StudentNo = '" + studentNo + "';" }
    });
  }

  var userID = 'S' + studentNo;
  if (getUser(userID)) fail('ALREADY_EXISTS', '使用者已存在：' + userID);

  var defaultPassword = defaultPasswordFromBirthday(school.birthday);
  var salt = generateSalt();
  var newUser = {
    userID: userID,
    name: school.name,
    role: role,
    password: '',
    email: school.email,
    class: school.className,
    club: String(p.club == null ? '' : p.club).trim(),
    grade: school.grade,
    isOfficer: !!p.isOfficer,
    passwordHash: hashPassword(defaultPassword, salt),
    salt: salt,
    status: 'Active'
  };
  DATA.users.push(newUser);

  return ok({
    userID: userID,
    name: school.name,
    role: role,
    class: school.className,
    grade: school.grade,
    email: maskEmail(school.email),
    defaultPassword: defaultPassword,
    note: '初始密碼由「生日 8 碼」推導，只在這個畫面顯示一次；正式版應寄到學校 Email 並要求首次登入更改。',
    sql: {
      studentLookup: "EXEC sp_get_student_profile @StudentNo = '" + studentNo + "';",
      insertUser: "INSERT INTO Users (UserID, Name, Role, Email, ClassName, Grade, PasswordHash, Salt) VALUES ('" +
        userID + "', N'" + school.name + "', '" + role + "', '" + school.email + "', '" +
        school.className + "', '" + school.grade + "', <hash>, <salt>);"
    }
  });
};

﻿/* setUserStatus (POST) —— 仅 Admin：啟用／停用帳號（軟停用） */
ACTIONS.setUserStatus = function (p) {
  requireOperator(p.userID, ['Admin'], '未授權的操作（只限管理員）');
  var targetID = String(p.targetUserID == null ? '' : p.targetUserID).trim();
  if (!targetID) fail('INVALID_PARAM', '缺少參數：targetUserID');
  var status = String(p.status == null ? '' : p.status).trim();
  if (status !== 'Active' && status !== 'Disabled') fail('VALIDATION_ERROR', 'status 必須為 Active 或 Disabled');

  var target = getUser(targetID);
  if (!target) fail('NOT_FOUND', '使用者不存在');
  if (target.userID.toUpperCase() === String(p.userID == null ? '' : p.userID).trim().toUpperCase()) {
    fail('VALIDATION_ERROR', '不能修改自己的帳號狀態');
  }
  if ((target.status || 'Active') === 'Deleted') fail('VALIDATION_ERROR', '已刪除的帳號不能改狀態');
  if (target.role === 'Admin' && status === 'Disabled' &&
      DATA.users.filter(function (u) { return u.role === 'Admin' && (u.status || 'Active') === 'Active'; }).length <= 1) {
    fail('VALIDATION_ERROR', '至少需要保留一位啟用中的管理員');
  }

  target.status = status;
  return ok({
    userID: target.userID,
    status: status,
    note: status === 'Disabled'
      ? '已停用：該帳號無法登入，但既有報名與出席紀錄保留。'
      : '已啟用：該帳號可以重新登入。',
    sql: { update: "UPDATE Users SET Status = '" + status + "' WHERE UserID = '" + target.userID + "';" }
  });
};

/* deleteUser (POST) —— 仅 Admin：軟刪除（Status = Deleted） */
ACTIONS.deleteUser = function (p) {
  requireOperator(p.userID, ['Admin'], '未授權的操作（只限管理員）');
  var targetID = String(p.targetUserID == null ? '' : p.targetUserID).trim();
  if (!targetID) fail('INVALID_PARAM', '缺少參數：targetUserID');

  var target = getUser(targetID);
  if (!target) fail('NOT_FOUND', '使用者不存在');
  if (target.userID.toUpperCase() === String(p.userID == null ? '' : p.userID).trim().toUpperCase()) {
    fail('VALIDATION_ERROR', '不能刪除自己的帳號');
  }
  if ((target.status || 'Active') === 'Deleted') fail('ALREADY_DELETED', '此帳號已經刪除');
  if (target.role === 'Admin' &&
      DATA.users.filter(function (u) { return u.role === 'Admin' && (u.status || 'Active') === 'Active'; }).length <= 1) {
    fail('VALIDATION_ERROR', '至少需要保留一位啟用中的管理員');
  }
  if (target.role === 'Teacher') {
    var hosted = DATA.events.filter(function (e) { return e.hostID === target.userID && e.status === 'Active'; }).length;
    if (hosted > 0) fail('VALIDATION_ERROR', '此老師仍有 ' + hosted + ' 個啟用中的活動，請先轉交或取消活動再刪除帳號');
  }

  target.status = 'Deleted';
  return ok({
    userID: target.userID,
    status: 'Deleted',
    note: '已刪除（軟刪除）：無法登入、也不顯示在一般名單；報名與出席紀錄保留供統計與稽核。',
    sql: { update: "UPDATE Users SET Status = 'Deleted' WHERE UserID = '" + target.userID + "';" }
  });
};

/* importStudents (POST) —— 仅 Admin：批次匯入新生（逐筆向學校資料庫核對） */
ACTIONS.importStudents = function (p) {
  requireOperator(p.userID, ['Admin'], '未授權的操作（只限管理員）');
  var source = String(p.source == null ? 'sql' : p.source).trim() || 'sql';
  if (source !== 'sql' && source !== 'csv') fail('VALIDATION_ERROR', 'source 必須為 sql 或 csv');

  var text = String(p.text == null ? '' : p.text);
  if (!text.trim()) fail('INVALID_PARAM', '缺少參數：text（每行一個學生編號）');

  var lines = text.split(/[\r\n;]+/);
  var seen = {};
  var created = [];
  var skipped = [];
  var errors = [];

  for (var i = 0; i < lines.length; i++) {
    var raw = lines[i].trim();
    if (!raw) continue;
    var parts = raw.split(',');
    var no = parts[0].trim().replace(/^[Ss]/, '');
    var role = parts.length > 1 && parts[1].trim() ? parts[1].trim() : 'Student';

    if (created.length >= 50) { skipped.push({ studentNo: no, reason: '超過單次 50 筆上限' }); continue; }
    if (!/^[0-9]{4}$/.test(no)) { errors.push({ studentNo: no, message: '學生編號格式應為 4 位數字' }); continue; }
    if (seen[no]) { skipped.push({ studentNo: no, reason: '輸入重複' }); continue; }
    seen[no] = true;
    if (['Student', 'Teacher', 'Admin'].indexOf(role) === -1) {
      errors.push({ studentNo: no, message: 'role 必須為 Student / Teacher / Admin' }); continue;
    }

    var userID = 'S' + no;
    if (getUser(userID)) { skipped.push({ studentNo: no, reason: '帳號已存在（' + userID + '）' }); continue; }

    var school = schoolStudent(no);
    if (!school) { errors.push({ studentNo: no, message: '學校資料庫查無此學生編號' }); continue; }

    var initialPassword = defaultPasswordFromBirthday(school.birthday);
    var salt = generateSalt();
    DATA.users.push({
      userID: userID, name: school.name, role: role, password: '',
      email: school.email, class: school.className, club: '', grade: school.grade,
      isOfficer: false, passwordHash: hashPassword(initialPassword, salt), salt: salt,
      status: 'Active'
    });
    created.push({
      userID: userID, name: school.name, role: role,
      class: school.className, grade: school.grade, initialPassword: initialPassword
    });
  }

  return ok({
    source: source,
    total: created.length + skipped.length + errors.length,
    created: created, skipped: skipped, errors: errors,
    note: '初始密碼為 pw＋生日（8 碼），只在本表顯示一次；請匯出後分發，並提醒學生首次登入後自行更改。',
    sql: {
      statement: source === 'sql'
        ? 'EXEC sp_get_student_profile @StudentNo IN (<每個編號>);'
        : '（CSV 模式：資料由使用者貼上，仍逐筆向學校資料庫核對姓名與班別）'
    }
  });
};

﻿/* requestPasswordReset (GET) —— Admin 或本人；示範模式直接回傳驗證碼 */
ACTIONS.requestPasswordReset = function (p) {
  var targetID = String(p.userID == null ? '' : p.userID).trim();
  if (!targetID) fail('INVALID_PARAM', '缺少參數：userID');

  var target = getUser(targetID);
  if (!target) fail('NOT_FOUND', '使用者不存在');

  var actor = getUser(String(p.actorID == null ? p.userID : p.actorID));
  if (!actor) fail('NOT_AUTHORIZED', '未授權的操作');
  if (actor.role !== 'Admin' && actor.userID !== target.userID) fail('NOT_AUTHORIZED', '只能重設自己的密碼');

  if (!target.email) fail('VALIDATION_ERROR', '此帳號沒有學校 Email，無法寄送驗證碼');

  var code = generateResetCode();
  RESET_CODES[target.userID] = {
    codeHash: hashPassword(code, 'reset:' + target.userID),
    expireAt: Date.now() + 10 * 60 * 1000,
    attempts: 0
  };

  return ok({
    userID: target.userID,
    email: maskEmail(target.email),
    expireMinutes: 10,
    attemptsLeft: 5,
    demoCode: code,
    note: '示範模式：不實際寄信，驗證碼直接顯示。正式版會寄到學校 Email，畫面只顯示遮罩地址。',
    sql: {
      studentLookup: "EXEC sp_get_student_profile @StudentNo = '" + target.userID.replace(/^S/, '') + "';",
      logReset: "INSERT INTO PasswordResetLog (UserID, RequestedAt, ExpireAt, Status) VALUES ('" +
        target.userID + "', GETDATE(), DATEADD(MINUTE, 10, GETDATE()), 'pending');"
    }
  });
};

/* confirmPasswordReset (POST) —— 驗證碼正確才改密碼 */
ACTIONS.confirmPasswordReset = function (p) {
  var targetID = String(p.userID == null ? '' : p.userID).trim();
  var actorID = String(p.actorID == null ? targetID : p.actorID).trim();
  var code = String(p.code == null ? '' : p.code).trim();
  var newPassword = p.password == null ? '' : String(p.password);

  if (!targetID) fail('INVALID_PARAM', '缺少參數：userID');
  if (!/^[0-9]{6}$/.test(code)) fail('VALIDATION_ERROR', '驗證碼應為 6 位數字');
  if (!newPassword || newPassword.length < 8) fail('VALIDATION_ERROR', '新密碼至少 8 個字元');
  if (newPassword === targetID) fail('VALIDATION_ERROR', '新密碼不可與帳號相同');

  var actor = getUser(actorID);
  var target = getUser(targetID);
  if (!actor || !target) fail('NOT_AUTHORIZED', '未授權的操作');
  if (actor.role !== 'Admin' && actor.userID !== target.userID) fail('NOT_AUTHORIZED', '只能重設自己的密碼');

  var rec = RESET_CODES[target.userID];
  if (!rec || Date.now() > rec.expireAt) fail('CODE_EXPIRED', '驗證碼已過期，請重新申請（10 分鐘內有效）');
  if (rec.attempts >= 5) {
    delete RESET_CODES[target.userID];
    fail('TOO_MANY_ATTEMPTS', '嘗試次數過多，請重新申請驗證碼');
  }
  if (!constantTimeEquals(rec.codeHash, hashPassword(code, 'reset:' + target.userID))) {
    rec.attempts += 1;
    fail('VALIDATION_ERROR', '驗證碼不正確（剩餘 ' + (4 - rec.attempts + 1) + ' 次）', { attemptsLeft: 4 - rec.attempts + 1 });
  }

  var salt = generateSalt();
  target.passwordHash = hashPassword(newPassword, salt);
  target.salt = salt;
  target.password = '';
  delete RESET_CODES[target.userID];

  return ok({
    userID: target.userID,
    note: '密碼已更新，請用新密碼登入。',
    sql: { update: "UPDATE Users SET PasswordHash = <hash>, Salt = <salt>, UpdatedAt = GETDATE() WHERE UserID = '" + target.userID + "';" }
  });
};

/* 测试辅助（仅 mock）：重置种子数据 + 登入失败纪录，不属于契约 API */
ACTIONS.__reset = function () {
  resetData();
  LOGIN_FAIL_MAP = {};
  RESET_CODES = {};
  return ok({ reset: true, now: nowStr() });
};

/* 测试辅助（仅 mock，v1.7）：解除某帐号锁定 */
ACTIONS.__unlock = function (p) {
  var id = String(p.userID == null ? '' : p.userID);
  clearLoginFailures(id);
  return ok({ unlocked: true, userID: loginFailKey(id) });
};

/* 测试辅助（仅 mock，v1.6）：检查资料层是否存在明文密码 */
ACTIONS.__dbcheck = function () {
  var plaintext = DATA.users.filter(function (u) {
    return String(u.password == null ? '' : u.password).length > 0;
  }).length;
  var hashed = DATA.users.filter(function (u) {
    return !!u.passwordHash && !!u.salt;
  }).length;
  var first = DATA.users[0] || {};
  return ok({
    users: DATA.users.length,
    parents: (DATA.parents || []).length,
    notifications: (DATA.notifications || []).length,
    plaintextPasswords: plaintext,
    hashedUsers: hashed,
    sample: {
      userID: first.userID || '',
      password: first.password == null ? '' : first.password,
      passwordHashLen: String(first.passwordHash || '').length,
      saltLen: String(first.salt || '').length
    }
  });
};

/* =============================================================================
 * 六、请求分发
 * =========================================================================== */

function dispatch(action, params) {
  if (!action) fail('INVALID_ACTION', '缺少 action 參數');
  var fn = Object.prototype.hasOwnProperty.call(ACTIONS, action) ? ACTIONS[action] : null;
  if (!fn) fail('INVALID_ACTION', '無效的操作：' + action);
  return fn(params || {});
}

function envelopeForError(err) {
  if (err instanceof ApiError) {
    return { success: false, code: err.code, message: err.message, data: err.data };
  }
  console.error('[SERVER_ERROR]', err && err.stack ? err.stack : err);
  return { success: false, code: 'SERVER_ERROR', message: '伺服器錯誤：' + (err && err.message ? err.message : String(err)), data: null };
}

/* --------------------------- 静态文件 MIME --------------------------- */

var MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8'
};

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Requested-With',
    'Access-Control-Max-Age': '86400'
  };
}

function sendJson(res, obj, status) {
  var body = Buffer.from(JSON.stringify(obj), 'utf8');
  var headers = corsHeaders();
  headers['Content-Type'] = 'application/json; charset=utf-8';
  headers['Content-Length'] = body.length;
  res.writeHead(status || 200, headers);
  res.end(body);
}

function sendText(res, status, text) {
  var body = Buffer.from(String(text), 'utf8');
  var headers = corsHeaders();
  headers['Content-Type'] = 'text/plain; charset=utf-8';
  headers['Content-Length'] = body.length;
  res.writeHead(status, headers);
  res.end(body);
}

/* --------------------------- 读取 POST body --------------------------- */

function readBody(req, callback) {
  var chunks = [];
  var size = 0;
  var done = false;

  req.on('data', function (chunk) {
    if (done) return;
    size += chunk.length;
    if (size > BODY_LIMIT) {
      done = true;
      callback(new Error('請求 body 過大'));
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', function () {
    if (done) return;
    done = true;
    callback(null, Buffer.concat(chunks).toString('utf8'));
  });
  req.on('error', function (err) {
    if (done) return;
    done = true;
    callback(err);
  });
}

/** 解析 body（JSON），失败时返回 null */
function parseJsonBody(text) {
  var s = String(text || '').trim();
  if (!s) return null;
  try {
    var obj = JSON.parse(s);
    return (obj && typeof obj === 'object' && !Array.isArray(obj)) ? obj : null;
  } catch (e) {
    return null;
  }
}

/* --------------------------- 静态文件 --------------------------- */

function serveStatic(req, res, pathname) {
  var rel = pathname === '/' ? '/login.html' : pathname;
  var decoded;
  try {
    decoded = decodeURIComponent(rel);
  } catch (e) {
    sendText(res, 400, '400 Bad Request');
    return;
  }

  var filePath = path.resolve(FRONTEND_ROOT, '.' + path.posix.normalize(decoded.split('\\').join('/')));
  var rootWithSep = FRONTEND_ROOT + path.sep;

  // 防目录穿越
  if (filePath !== FRONTEND_ROOT && filePath.indexOf(rootWithSep) !== 0) {
    sendText(res, 403, '403 Forbidden');
    return;
  }

  fs.stat(filePath, function (err, stat) {
    if (err || !stat.isFile()) {
      sendText(res, 404, '404 Not Found：' + decoded + '（前端檔案尚未建立？請確認 1-frontend/ 目錄）');
      return;
    }
    var ext = path.extname(filePath).toLowerCase();
    var type = MIME[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': stat.size,
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*'
    });
    if (req.method === 'HEAD') { res.end(); return; }
    var stream = fs.createReadStream(filePath);
    stream.on('error', function () { res.destroy(); });
    stream.pipe(res);
  });
}

/* --------------------------- HTTP server --------------------------- */

var server = http.createServer(function (req, res) {
  var parsed = urlLib.parse(req.url, true);
  var pathname = parsed.pathname || '/';
  var query = parsed.query || {};

  // CORS 预检
  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders());
    res.end();
    return;
  }

  // API 路由：/api 或 /api/
  if (pathname === API_PREFIX || pathname === API_PREFIX + '/') {
    if (req.method === 'POST') {
      readBody(req, function (err, text) {
        if (err) {
          sendJson(res, { success: false, code: 'INVALID_PARAM', message: err.message, data: null });
          return;
        }
        var params = {};
        var k;
        for (k in query) { if (Object.prototype.hasOwnProperty.call(query, k)) params[k] = query[k]; }
        var body = parseJsonBody(text);
        if (body) {
          for (k in body) { if (Object.prototype.hasOwnProperty.call(body, k)) params[k] = body[k]; }
        } else if (String(text || '').trim() && !body) {
          sendJson(res, { success: false, code: 'INVALID_PARAM', message: 'POST body 必須為合法 JSON', data: null });
          return;
        }
        var result;
        try {
          result = dispatch(params.action, params);
        } catch (e) {
          result = envelopeForError(e);
        }
        sendJson(res, result);
      });
      return;
    }

    // GET
    var resultGet;
    try {
      resultGet = dispatch(query.action, query);
    } catch (e) {
      resultGet = envelopeForError(e);
    }
    sendJson(res, resultGet);
    return;
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    serveStatic(req, res, pathname);
    return;
  }

  sendText(res, 405, '405 Method Not Allowed');
});

server.on('error', function (err) {
  if (err && err.code === 'EADDRINUSE') {
    console.error('[錯誤] 連接埠 ' + PORT + ' 已被占用，請先關閉舊的 server 或設定環境變數 PORT。');
    process.exit(1);
  }
  console.error('[錯誤]', err && err.message ? err.message : err);
  process.exit(1);
});

server.listen(PORT, '127.0.0.1', function () {
  console.log('============================================================');
  console.log(' CampusEventSystem · 本地 mock 後端已啟動');
  console.log('   API      ：http://127.0.0.1:' + PORT + API_PREFIX);
  console.log('   前端頁面 ：http://127.0.0.1:' + PORT + '/');
  console.log('   Health   ：http://127.0.0.1:' + PORT + API_PREFIX + '?action=health');
  console.log('   測試帳號 ：U001 / admin123      （管理員）');
  console.log('              T001 / teacher123    （老師·李老師）');
  console.log('              T002 / teacher123    （老師·黃老師）');
  console.log('              S2201~S2205 / student123（學生）');
  console.log('   種子資料 ：8 用戶 / 10 活動 / 17 報名 / 4 紅日（記憶體，重啟即重置）');
  console.log('   版本     ：v' + VERSION + '（含必須參加、白名單、點名時序、只限學生報名、資格預覽、統計口徑、Modal 疊放修正、報名橫幅、Parents 工作表、帳號管理、演示模式）');
  console.log('   停止服務 ：Ctrl + C');
  console.log('============================================================');
});
