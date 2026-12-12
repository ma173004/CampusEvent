# 05 · API 契约与数据字典（内部开发契约 / Single Source of Truth）

> 本文件是前后端**唯一**契约。任何人（人或 AI）改接口，必须先改本文件。
> 技术栈：原生 HTML/CSS/JS + Bootstrap 5 + FullCalendar 6 + Chart.js 4；后端 Google Apps Script + Google 试算表；另附本地 Node mock server 便于离线演示。
> 版本：v1.15.1（2026-12-12）｜ 完整参数与响应范例见 `22_API接口手册.md`，版本历史见 `CHANGELOG.md`。

---

## 0. 目录与职责

```
CampusEventSystem/
├── 1-frontend/                 静态前端（可直接丢 GitHub Pages / Live Server）
│   ├── login.html dashboard.html events.html event_detail.html
│   ├── admin.html stats.html my_data.html privacy.html
│   └── assets/css/style.css
│       assets/js/api.js        ← API 封装（全局 API）
│       assets/js/auth.js       ← 登录态 + 导航（全局 CES_AUTH / CES_UI）
│       assets/js/calendar.js   ← 首页日历
│       assets/js/event.js      ← 活动列表 / 详情
│       assets/js/admin.js      ← 后台 + 图表
│       assets/img/logo.png
├── 2-backend/                  01_Code.gs … 10_Account.gs（贴进 GAS 项目）
├── 3-docs/                     交付文档
└── 4-local-demo/               Node 本地 mock 后端（无依赖，端口 8787）
```

**硬性不变量**
1. 时间统一字符串格式 `YYYY-MM-DD HH:mm`（24 小时制，本机时区 Asia/Hong_Kong，不带时区后缀）。前端 `<input type="datetime-local">` 得到的 `YYYY-MM-DDTHH:mm` 需转成空格格式再提交。
2. 所有 JSON 字段名大小写敏感，按本文件为准。
3. 页面路径为相对路径（如 `events.html`、`assets/css/style.css`），不得写绝对路径。
4. 仅使用 Bootstrap 5.3 与下文列出的 CSS 类；不引入 Vue/React/jQuery。
5. 所有用户可见文案使用**繁体中文**；代码注释可用简体。

---

## 1. 数据字典（Google 试算表 6 张 Sheet）

### 1.1 `Users`（12 栏）
| 列 | 字段 | 说明 |
|---|---|---|
| A | UserID | 主键。学生学号 S2201…，教师工号 T001…，管理员 U001 |
| B | Name | 姓名 |
| C | Role | `Student` / `Teacher` / `Admin`（存英文原值，显示中文） |
| D | Password | 明文欄位，v1.6 起**只保留作迁移用途并清空**，任何 API 都不回传 |
| E | Email | 通知邮箱 |
| F | Class | 班级，如 `5A`；教师留空 |
| G | Club | 学会，逗号分隔，如 `美術學會,義工團` |
| H | Grade | 年级，如 `S5` |
| I | IsOfficer | `TRUE` / `FALSE`（学生干事） |
| J | PasswordHash | `SHA-256(Salt + ":" + password)` 的 64 字小写 hex（v1.6） |
| K | Salt | 32 字 hex 随机盐，每人独立（v1.6） |
| L | Status | `Active`（默认）/ `Disabled` / `Deleted`（v1.10，软删除） |

### 1.2 `Events`（18 栏）
| 列 | 字段 | 说明 |
|---|---|---|
| A | EventID | 主键，规则：`EventStart 的 yyyymmdd` + 小写字母序号，如 `20261020a` |
| B | Name | 活动名 |
| C | Category | 分类：`學術` / `藝術` / `體育` / `服務` / `講座` / `其他`（自由文本） |
| D | Location | 地点 |
| E | RegStart | 报名开始 `YYYY-MM-DD HH:mm` |
| F | RegEnd | 报名截止 |
| G | EventStart | 活动开始 |
| H | EventEnd | 活动结束 |
| I | EligibleClasses | 允许班级，逗号分隔；`ALL` = 不限 |
| J | EligibleClubs | 允许学会，逗号分隔；`ALL` = 不限 |
| K | EligibleGrades | 允许年级，逗号分隔；`ALL` = 不限 |
| L | RequireOfficer | `TRUE` = 仅干事可报 |
| M | MaxQuota | 名额上限，正整数；`0` = 不限 |
| N | HostID | 负责老师 UserID |
| O | Description | 简介 |
| P | Status | `Active` / `Cancelled`（软删除 = Cancelled） |
| Q | CreatedAt | 创建时间 `YYYY-MM-DD HH:mm` |
| R | IsMandatory | `TRUE` = 必须参加（自动报名、不可取消）；旧数据缺列视為 `FALSE`（v1.1） |

### 1.3 `Registrations`（A–F 与 R–T 栏；G–Q 保留未用）
| 列 | 字段 | 说明 |
|---|---|---|
| A | RegID | 主键 `R` + 时间戳 + 3 位随机数，如 `R20261018093000123` |
| B | EventID | 关联活动 |
| C | UserID | 关联用户 |
| D | Status | `Confirmed` / `Waitlist` / `Cancelled` |
| E | Attended | `Yes` / `No` |
| F | RegTime | 报名时间 `YYYY-MM-DD HH:mm`（候补先来后到排序依据） |
| R | FollowUp | 未出席跟进：`待跟進` / `已通知` / `請假` / `豁免`（空白＝待跟进，v1.14） |
| S | FollowUpNote | 跟进备注（可空） |
| T | NotifiedAt | 最后一次通知时间 `YYYY-MM-DD HH:mm`（可空） |

### 1.4 `Holidays`
| 列 | 字段 | 说明 |
|---|---|---|
| A | Date | `YYYY-MM-DD` |
| B | Name | 假日名称 |

### 1.5 `Parents`（第 5 张表，v1.11）
| 列 | 字段 | 说明 |
|---|---|---|
| A | StudentID | 学生学号（如 `S2201`）；同一学生多笔时取最后一笔 |
| B | ParentName | 家长姓名 |
| C | ParentEmail | 家长 Email（选填） |
| D | ParentPhone | 家长电话（选填，API 回传时遮罩末 4 码） |

### 1.6 `NotificationLog`（第 6 张表，v1.14，10 栏）
| 列 | 字段 | 说明 |
|---|---|---|
| A | LogID | `NL` + 时间戳 + 序号 |
| B | EventID | 哪个活动 |
| C | EventName | 活动名称（方便直接看） |
| D | UserID | 学生学号 |
| E | Recipient | `student` / `parent` |
| F | Channel | `Email` / `SMS` |
| G | Contact | 收件 Email 或遮罩电话（`****4567`） |
| H | Status | `Sent`（示范模式亦记 Sent，`Note` 会注明未实际送出） |
| I | SentAt | `YYYY-MM-DD HH:mm` |
| J | Note | 例：「示範模式（未實際送出）」 |

> 表头由 `07_Utils.gs` 的 `setupDatabase()` 建立；旧表缺栏会自动补齐。

---

## 2. 统一返回格式

后端（GAS）与 mock server 均以 **HTTP 200** 返回，靠 `success` 字段判断。响应头需 `Content-Type: application/json; charset=utf-8`。

```jsonc
// 成功
{ "success": true, "data": { /* 各接口自定义 */ } }

// 失败
{ "success": false, "code": "NOT_ELIGIBLE", "message": "不符合報名資格（限美術學會）", "data": null }
```

基础错误码：`INVALID_ACTION` `INVALID_PARAM` `AUTH_FAILED` `NOT_AUTHORIZED` `NOT_ELIGIBLE` `ALREADY_REGISTERED` `REG_CLOSED` `EVENT_STARTED` `NOT_FOUND` `CONFLICT` `NOT_REGISTERED` `VALIDATION_ERROR` `SERVER_ERROR`
后续版本追加：`ROLE_NOT_ALLOWED`（v1.2）`MANDATORY_EVENT` `EVENT_NOT_STARTED`（v1.1）`PRIVACY_NOT_ACCEPTED` `ACCOUNT_LOCKED`（v1.7）`ALREADY_EXISTS`（v1.9）`CODE_EXPIRED` `TOO_MANY_ATTEMPTS`（v1.9）`ACCOUNT_DISABLED` `ALREADY_DELETED`（v1.10）`EVENT_NOT_ENDED` `NOTHING_TO_NOTIFY`（v1.14）。

**请求方式**
- 读接口：`GET {BASE}?action=xxx&其他参数=…`（参数需 URL 编码）
- 写接口：`POST {BASE}`，body 为 JSON 字符串，`Content-Type: text/plain;charset=utf-8`（绕过 GAS 的 CORS 预检），body 内必须含 `action`。
- GAS 的 Web App URL 形如 `https://script.google.com/macros/s/AKfy…/exec`（前端直接用，不做重定向）。
- mock server 地址 `http://127.0.0.1:8787/api`。

---

## 3. API 契约（v1.0–v1.3 的 13 个核心 action）

> 完整请求／回傳範例、底層檔案與「資料怎麼用」見 `22_API接口手册.md`；此處只列契約要點（參數、關鍵欄位、錯誤碼）。**改接口必須先改本節。**
> 全部走同一個入口（GAS Web App 的 `/exec` 或 mock 的 `/api`）：GET 用 query string，POST 用 JSON body，回應一律 HTTP 200 + `{success,data}` 或 `{success:false,code,message}`（見 §2）。

| # | action | 方法 | 主要参数 | 成功 data 要点 | 错误码 |
|---|---|---|---|---|---|
| 3.1 | `login` | POST | `userID,password,agreePrivacy` | `user{userID,name,role,email,class,club,grade,isOfficer}, now` | `AUTH_FAILED` `PRIVACY_NOT_ACCEPTED` `ACCOUNT_LOCKED` |
| 3.2 | `getEvents` | GET | `userID?,sort=time\|latest` | `now, events[EventView]` | — |
| 3.3 | `getEvent` | GET | `eventID,userID?` | `event:EventView` | `NOT_FOUND` |
| 3.4 | `getCalendarData` | GET | `userID` | `holidays[], events[]{…,type}, now` | — |
| 3.5 | `registerEvent` | POST | `eventID,userID,confirm?` | `status(Confirmed\|Waitlist), registration{}` | 见 3.1 节逻辑 |
| 3.6 | `cancelRegistration` | POST | `eventID,userID` | `promoted:{userID,name}\|null` | `MANDATORY_EVENT` `NOT_REGISTERED` |
| 3.7 | `manageEvent` | POST | `mode=create\|update\|cancel, event{}` | `eventID`（create 时生成） | `NOT_AUTHORIZED` `VALIDATION_ERROR` |
| 3.8 | `getParticipantList` | GET | `eventID,userID` | `event, confirmed[], waitlist[]` | `NOT_AUTHORIZED` |
| 3.9 | `markAttendance` | POST | `eventID,userID,targetUserID,attended` | `eventID,targetUserID,attended` | `EVENT_NOT_STARTED` `NOT_REGISTERED` |
| 3.10 | `getDashboardStats` | GET | `userID` | `totals, byClass[], byCategory[], byEvent[], byGrade[]` | — |
| 3.11 | `getUsers` | GET | `userID`（Admin） | `users[]{…,status}`（不含 Password/Salt） | `NOT_AUTHORIZED` |
| 3.12 | `updateUserRole` | POST | `targetUserID,role`（Admin） | `userID,role` | `VALIDATION_ERROR` |
| 3.13 | `health` | GET | — | `ok,time,version:"1.15"`（页面 v1.15.1） | — |
| 3.14 | 邮件（定时触发器，非 HTTP） | — | — | 每天 08:00 提醒 + v1.14 起 `sendAbsenceNotifications()` | — |

**`EventView`** = `Events` 全部字段 + 计算字段：`isMandatory,started,registeredCount,waitlistCount,remaining,myStatus,isEligible,eligibleReason,hasConflict,isFull,isRegOpen`，外加上下文用的 `hostName`。無 `userID` 時 `myStatus=null`、`isEligible=true`、`hasConflict=false`。

### 3.1 关键逻辑（顺序不可调换）

- **`registerEvent`**：①活动存在且 `Status=Active`、使用者 `role=Student`（否则 `NOT_FOUND`／`ROLE_NOT_ALLOWED`）→ ②资格（`ALL` 跳过；`RequireOfficer`）不符 `NOT_ELIGIBLE` → ③已报名且非 Cancelled → `ALREADY_REGISTERED` → ④`now<RegStart`「報名尚未開始」／`>RegEnd`「報名已截止」→ `REG_CLOSED` → ⑤已开始 → `EVENT_STARTED` → ⑥撞期（同日已有 Confirmed 且 `confirm!==true`）→ `CONFLICT`，`data.conflicts[]{eventID,name,eventStart,eventEnd}` → ⑦`Confirmed` 数 < `MaxQuota`（或 0）→ Confirmed，否则 Waitlist → ⑧写表（复用该用户该活动旧的 Cancelled 行）。
- **`cancelRegistration`**：仅 Student；`IsMandatory` → `MANDATORY_EVENT`；自己改 `Cancelled`；原为 Confirmed 时取该活动 Waitlist 中 `RegTime` 最早者升 `Confirmed`，GAS 环境发邮件通知。
- **`manageEvent`**：Teacher 只能操作 `HostID` 自己的活动；`Name/Location/EventStart/EventEnd` 必填，`RegStart<RegEnd<EventStart<EventEnd`，`MaxQuota` 为 ≥0 整数；资格三栏只接受 `ALL`／空／白名单逗号串（班 24／级 6／学会 10），否则 `VALIDATION_ERROR`；`isMandatory=true` 时自动为所有符合资格且无有效报名的学生建立 Confirmed 报名，成功 data 追加 `autoEnrolled:N`。
- **`markAttendance`**：权限 → 活动 Active → `now<EventStart` 回 `EVENT_NOT_STARTED`「活動尚未開始，不能點名」→ 目标须有 Confirmed 报名（`NOT_REGISTERED`）。
- **`getDashboardStats` 口径**：`attendanceRate` 与 `attendance` 只计**已开始**的 Active 活动；`byGrade` 固定回传 S1–S6 六列；`totals.confirmed/attended` 为全站口径。
- **`getCalendarData` 的 `type`**：`host` > `joined`（Confirmed+Waitlist）> `other`；`now` 是 v1.4 起**前端唯一时间来源**。
---

## 4. 前端共享层

### 4.1 `assets/js/api.js`
```js
window.API = {
  baseURL,                              // 自动：localhost→http://127.0.0.1:8787/api，否则 GAS_URL；可被 localStorage.ces_api_base 覆盖
  request(action, params, method),      // Promise<data>；失败 reject(Error{code,data,message})
  health(), login(userID,password,agreePrivacy),
  getEvents({userID, sort}), getEvent(eventID, userID), getCalendarData(userID),
  registerEvent(eventID, userID, confirm), cancelRegistration(eventID, userID),
  manageEvent(userID, mode, event), getParticipantList(eventID, userID),
  markAttendance(eventID, userID, targetUserID, attended),
  getDashboardStats(userID), getUsers(userID), updateUserRole(userID, targetUserID, role),
  // v1.2 起陆续加入：previewEligibility、exportReport、notifyParents、createUser、
  // requestPasswordReset、confirmPasswordReset、setUserStatus、deleteUser、
  // importStudents、getAbsenceList、notifyAbsentees、setAbsenceFollowUp
};
```
错误用法：`API.registerEvent(...).catch(err => { if (err.code === 'CONFLICT') { err.data.conflicts ... } })`。

### 4.2 `assets/js/auth.js`
```js
window.CES_AUTH = {
  getUser(), requireLogin(roles), login(userID, password), logout(), isRole(...roles),
  IDLE_MINUTES: 30, touch(), isIdleExpired()
};
window.CES_UI = {
  renderNav(activePage),                    // activePage: 'dashboard'|'events'|'admin'|'stats'|'my_data'
  toast(message, type), banner(message, type, opts),  // banner 在導覽列下方，5.2 秒
  confirmDialog({title, body, okText, cancelText}),
  fmtDT(str), fmtDate(str), fmtTime(str), escapeHtml(str),
  roleLabel(role), statusBadge(status), qs(name), loading(el, on)
};
```

### 4.3 页面骨架（所有页面统一）
```html
<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>… · 校園活動管理系統</title>
<link href="…/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
<link href="…/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css" rel="stylesheet">
<link href="assets/css/style.css" rel="stylesheet"></head>
<body data-page="dashboard" class="bg-body-tertiary">
<a class="skip-link" href="#main">跳至主要內容</a><div id="ces-nav"></div>
<main id="main" class="ces-page container-xxl" tabindex="-1">…</main>
<script src="…/bootstrap.bundle.min.js"></script><script src="assets/js/api.js"></script><script src="assets/js/auth.js"></script>
</body></html>
```
CDN：FullCalendar 6 `fullcalendar@6.1.15/index.global.min.js`（+ `locales-all.global.min.js`，`locale:'zh-tw'`）；Chart.js 4 `chart.js@4.4.3/dist/chart.umd.min.js`。

### 4.4 CSS 类（style.css 已实现，直接用）
`ces-page` `ces-hero` `ces-toolbar` `ces-card` `ces-card-title` `ces-grid` `ces-stat-grid` `ces-stat` `ces-stat-value` `ces-stat-label` `ces-empty` `ces-loading` `.table-ces` `.badge-status.is-confirmed/.is-waitlist/.is-cancelled` `.badge-mandatory` `.chip-group` `.chip-option` `.tag` `.tag-soft` `.role-badge.role-student/.role-teacher/.role-admin` `.calendar-legend` `.legend-dot.is-holiday/.is-host/.is-joined` `.btn-ces-primary` `.section-title` `.muted` `.fc-event-host/.fc-event-joined/.fc-event-mandatory/.fc-day-holiday` `.filter-bar` `.card-cover` `a.skip-link`。
> 不新增 `<style>` 块；确需微调时用 Bootstrap utilities（mt-3, d-flex…）。

---

## 5. 种子数据（GAS `setupDatabase()` 与 mock server 共用）

### 5.1 账号（密码均为明文；建库后立即转为加盐杂凑）
| UserID | Name | Role | Password | Email | Class | Club | Grade | IsOfficer |
|---|---|---|---|---|---|---|---|---|
| U001 | 陳主任 | Admin | admin123 | admin@school.edu.hk | | | | FALSE |
| T001 | 李老師 | Teacher | teacher123 | t001@school.edu.hk | | 美術學會,義工團 | | FALSE |
| T002 | 黃老師 | Teacher | teacher123 | t002@school.edu.hk | | 體育學會 | | FALSE |
| S2201 | 王小明 | Student | student123 | s2201@school.edu.hk | 5A | 美術學會,義工團 | S5 | TRUE |
| S2202 | 李小花 | Student | student123 | s2202@school.edu.hk | 5B | 美術學會 | S5 | FALSE |
| S2203 | 張大文 | Student | student123 | s2203@school.edu.hk | 4A | 體育學會 | S4 | FALSE |
| S2204 | 陳小美 | Student | student123 | s2204@school.edu.hk | 6A | 義工團 | S6 | FALSE |
| S2205 | 林小強 | Student | student123 | s2205@school.edu.hk | 4B | 無 | S4 | FALSE |

### 5.2 红日
2026-10-01 國慶日；2026-10-18 重陽節；2026-12-25 聖誕節；2027-01-01 元旦。

### 5.3 活动（10 个；CreatedAt 均 2026-10-01 09:00，Status=Active）
| EventID | Name | Category | Location | RegStart | RegEnd | EventStart | EventEnd | Classes | Clubs | Grades | Officer | Quota | HostID | Mandatory |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 20260925a | 中秋節慶祝會 | 其他 | 禮堂 | 2026-09-10 08:00 | 2026-09-20 18:00 | 2026-09-25 15:00 | 2026-09-25 17:00 | ALL | ALL | ALL | FALSE | 100 | T002 | TRUE |
| 20261019a | 升旗禮（必須參加示範） | 其他 | 操場 | 2026-10-15 08:00 | 2026-10-18 18:00 | 2026-10-19 08:00 | 2026-10-19 08:30 | ALL | ALL | ALL | FALSE | 0 | T001 | TRUE |
| 20261020a | 旅行日介紹工作坊 | 學術 | 禮堂 | 2026-10-10 08:00 | 2026-10-19 18:00 | 2026-10-20 09:00 | 2026-10-20 12:00 | ALL | ALL | ALL | FALSE | 60 | T001 | FALSE |
| 20261020b | 圖書館導賞 | 學術 | 圖書館 | 2026-10-10 08:00 | 2026-10-19 18:00 | 2026-10-20 14:00 | 2026-10-20 15:30 | ALL | ALL | ALL | FALSE | 30 | T002 | FALSE |
| 20261021a | 園藝工作坊（候補示範） | 其他 | 校園花園 | 2026-10-10 08:00 | 2026-10-20 18:00 | 2026-10-21 15:00 | 2026-10-21 17:00 | ALL | ALL | ALL | FALSE | 2 | T001 | FALSE |
| 20261022a | 美術學會寫生比賽 | 藝術 | 校園花園 | 2026-10-12 08:00 | 2026-10-21 23:59 | 2026-10-22 14:00 | 2026-10-22 17:00 | ALL | 美術學會 | ALL | FALSE | 20 | T001 | FALSE |
| 20261024a | 義工團老人院探訪 | 服務 | 安老院（校外） | 2026-10-12 08:00 | 2026-10-22 18:00 | 2026-10-24 09:00 | 2026-10-24 12:00 | ALL | 義工團 | ALL | FALSE | 15 | T001 | FALSE |
| 20261028a | 籃球友誼賽 | 體育 | 籃球場 | 2026-10-15 08:00 | 2026-10-26 18:00 | 2026-10-28 15:30 | 2026-10-28 17:30 | ALL | 體育學會 | ALL | FALSE | 30 | T002 | FALSE |
| 20261031a | 萬聖節派對 | 其他 | 學生活動中心 | 2026-10-15 08:00 | 2026-10-29 18:00 | 2026-10-31 18:00 | 2026-10-31 21:00 | ALL | ALL | ALL | TRUE | 30 | T001 | FALSE |
| 20261103a | 升學講座 | 講座 | 禮堂 | 2026-10-15 08:00 | 2026-11-01 18:00 | 2026-11-03 14:00 | 2026-11-03 16:00 | ALL | ALL | S5,S6 | FALSE | 200 | T002 | FALSE |

### 5.4 报名（17 笔；RegTime 递增，Attended 用于统计）
| EventID | UserID | Status | Attended | RegTime |
|---|---|---|---|---|
| 20260925a | S2201 | Confirmed | Yes | 2026-09-11 09:00 |
| 20260925a | S2202 | Confirmed | Yes | 2026-09-11 10:00 |
| 20260925a | S2203 | Confirmed | No | 2026-09-12 10:00 |
| 20260925a | S2204 | Confirmed | No | 2026-09-12 09:00 |
| 20260925a | S2205 | Confirmed | No | 2026-09-12 11:00 |
| 20261019a | S2201–S2205 | Confirmed | No | 2026-10-16 09:00–09:04（5 笔，必须参加自动报名） |
| 20261020a | S2201 | Confirmed | No | 2026-10-11 09:00 |
| 20261020a | S2202 | Confirmed | No | 2026-10-11 10:00 |
| 20261021a | S2201 | Confirmed | No | 2026-10-11 11:00 |
| 20261021a | S2202 | Confirmed | No | 2026-10-11 12:00 |
| 20261021a | S2203 | Waitlist | No | 2026-10-11 13:00 |
| 20261022a | S2201 | Confirmed | No | 2026-10-13 09:00 |
| 20261028a | S2203 | Confirmed | No | 2026-10-16 09:00 |
> 冲突演示：S2201 已报名 20261020a（09:00-12:00），再报 20261020b（14:00-15:30）应触发 `CONFLICT`。
> 候补演示：20261021a 名额 2 已满，S2203 在 Waitlist；S2201 取消后 S2203 自动升为 Confirmed。

### 5.5 家长与通知
`Parents` 5 笔（S2201–S2205 各一位主要家长）；`NotificationLog` 初始为空，通知后累积。

---

## 6. 各页面验收要点

- **login.html**：账号密码 + 隐私勾选 → `CES_AUTH.login` → 跳 `dashboard.html`（或 `?next=`）；错误提示；回车提交；显示测试账号提示卡（**正式站已移除**）。
- **dashboard.html**：`requireLogin()`；FullCalendar 月视图（`locale:'zh-tw'`，红日 `fc-day-holiday`、主持蓝、参加绿、必须参加深红），下方「即將舉行的活動」；点击事件跳 `event_detail.html?id=…`。
- **events.html**：四个 Tab（全部／符合資格／已參加／未參加）+ 搜索 + 多維篩選 + 排序 + 卡片列表 + 快速报名（撞期弹确认）。
- **event_detail.html**：`?id=` 取详情；信息表含「參加性質」；报名/取消/候补按钮按状态渲染；撞期二次确认；名额与资格提示。
- **admin.html**：`requireLogin(['Teacher','Admin'])`；活动管理（modal 表单 + 前端校验）、报名与点名（选活动 → 两表 + 点名 + 导出 + 通知家长）、未出席管理（v1.14）、权限管理（仅 Admin）、接口说明（仅 Admin）。
- **stats.html**：`requireLogin(['Teacher','Admin'])`；统计卡 + 饼图 + 柱状图 + 各級別參與與出席（v1.15）+ 活动明细表。
- **my_data.html**：个人资料与报名纪录（含导出）。
- **privacy.html**：隐私政策全文，与 `13_安全与隐私.md` 对应。

---

## 7. 版本变更摘要（v1.1–v1.15.1）

| 版本 | 日期 | 新增／变更的 action、字段、错误码 |
|---|---|---|
| v1.1 | 2026-10 | Events 加 R 欄 `IsMandatory`；`manageEvent` 支援自动报名（`autoEnrolled`）；资格三栏白名单；`cancelRegistration` → `MANDATORY_EVENT`；`markAttendance` → `EVENT_NOT_STARTED`；EventView 加 `isMandatory`/`started`；`getDashboardStats` 加 `startedEvents`/`pendingEvents`，`attendanceRate` 只计已开始活动 |
| v1.2 | 2026-10 | `registerEvent`/`cancelRegistration` 限 Student → `ROLE_NOT_ALLOWED`；新增 `previewEligibility`；`totals.attendance`（scope/eventCount/confirmed/attended/absent/rate） |
| v1.4 | 2026-11 | `getCalendarData` 加 `now`；前端横幅 `CES_UI.banner()`；z-index 阶梯 1030<1045<1050<1055<1090 |
| v1.5 | 2026-11 | 无后端变更：活动多维筛选与双向排序、点名页活动筛选与状态徽章 |
| v1.6 | 2026-11 | Users 加 J `PasswordHash`、K `Salt`；`login` 改加盐 SHA-256 验证并自动升级旧明文；新增 `migratePasswords()`；不回传密码字段 |
| v1.7 | 2026-11 | `login` 加 `agreePrivacy` → `PRIVACY_NOT_ACCEPTED`；连续 5 次失败锁 15 分钟 → `ACCOUNT_LOCKED`；账号 `trim().toUpperCase()` 正规化；前端 30 分钟逾时登出；mock 加 `__unlock` |
| v1.8 | 2026-11 | 新增 `exportReport`、`notifyParents`（`mode:'demo'`、`sent:false`、遮罩电话）；`getDashboardStats` 补 `requireOperator_` 权限 |
| v1.9 | 2026-11 | 新增 `createUser`、`requestPasswordReset`、`confirmPasswordReset`；新错误码 `ALREADY_EXISTS`/`CODE_EXPIRED`/`TOO_MANY_ATTEMPTS`；验证码 10 分钟、5 次上限 |
| v1.10 | 2026-12 | 新增 `setUserStatus`、`deleteUser`、`importStudents`；Users 加 L `Status`；`login` 加 `ACCOUNT_DISABLED`；`deleteUser` → `ALREADY_DELETED`；演示模式 UI |
| v1.11 | 2026-12 | 新增第 5 张表 `Parents`；`notifyParents` 改读工作表，回传 `source`/`parentsCount`，空表回 `fallback` |
| v1.12 | 2026-12 | 无 API 变更；管理員「接口說明」分頁（`API_SPECS`），列出 25 个 action |
| v1.13 | 2026-12 | 新增 `my_data.html`（我的資料）与全站资料集导出；表结构版本号；无新 action |
| v1.14 | 2026-12 | 新增 `getAbsenceList`、`notifyAbsentees`、`setAbsenceFollowUp`；新错误码 `EVENT_NOT_ENDED`/`NOTHING_TO_NOTIFY`；Registrations 加 R/S/T 欄；新增第 6 张表 `NotificationLog`；每日触发器加 `sendAbsenceNotifications()` |
| v1.15 | 2026-12 | 无新 action；`getDashboardStats` 加 `byGrade`（8 欄、S1–S6）；统计页年级筛选 |
| v1.15.1 | 2026-12 | 无 API 变更；修正未出席「匯出 CSV」`downloadCsv is not defined`（前端作用域），补 7 项按钮回归 |

> 完整参数与回应范例见 `22_API接口手册.md`；版本历史与修订原因见 `CHANGELOG.md`；现行 25 个 action 的权限与资料流见 `09_系统架构说明.md`、`14_权限矩阵.md`。
