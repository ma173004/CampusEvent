# 05 · API 契约与数据字典（内部开发契约 / Single Source of Truth）

> 本文件是前后端**唯一**契约。任何人（人或 AI）改接口，必须先改本文件。
> 技术栈：原生 HTML/CSS/JS + Bootstrap 5 + FullCalendar 6 + Chart.js 4；后端 Google Apps Script + Google 试算表；另附本地 Node mock server 便于离线演示。

---

## 0. 目录与职责

```
CampusEventSystem/
├── 1-frontend/                 静态前端（可直接丢 GitHub Pages / Live Server）
│   ├── login.html dashboard.html events.html event_detail.html admin.html stats.html
│   └── assets/css/style.css
│       assets/js/api.js        ← Lead 提供：API 封装（全局 API）
│       assets/js/auth.js       ← Lead 提供：登录态 + 导航（全局 CES_AUTH / CES_UI）
│       assets/js/calendar.js   ← 首页日历
│       assets/js/event.js      ← 活动列表 / 详情
│       assets/js/admin.js      ← 后台 + 图表
│       assets/img/logo.png
├── 2-backend/                  01_Code.gs … 07_Utils.gs（贴进 GAS 项目）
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

## 1. 数据字典（Google 试算表 4 张 Sheet）

### 1.1 `Users`
| 列 | 字段 | 说明 |
|---|---|---|
| A | UserID | 主键。学生学号 S2201…，教师工号 T001…，管理员 U001 |
| B | Name | 姓名 |
| C | Role | `Student` / `Teacher` / `Admin`（存英文原值，显示中文） |
| D | Password | 明文（本项目按方案要求不做加密） |
| E | Email | 通知邮箱 |
| F | Class | 班级，如 `5A`；教师留空 |
| G | Club | 学会，逗号分隔，如 `美術學會,義工團` |
| H | Grade | 年级，如 `S5` |
| I | IsOfficer | `TRUE` / `FALSE`（学生干事） |

### 1.2 `Events`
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

### 1.3 `Registrations`
| 列 | 字段 | 说明 |
|---|---|---|
| A | RegID | 主键 `R` + 时间戳 + 3 位随机数，如 `R20261018093000123` |
| B | EventID | 关联活动 |
| C | UserID | 关联用户 |
| D | Status | `Confirmed` / `Waitlist` / `Cancelled` |
| E | Attended | `Yes` / `No` |
| F | RegTime | 报名时间 `YYYY-MM-DD HH:mm`（候补先来后到排序依据） |

### 1.4 `Holidays`
| 列 | 字段 | 说明 |
|---|---|---|
| A | Date | `YYYY-MM-DD` |
| B | Name | 假日名称 |

---

## 2. 统一返回格式

后端（GAS）与 mock server 均以 **HTTP 200** 返回，靠 `success` 字段判断。响应头需 `Content-Type: application/json; charset=utf-8`。

```jsonc
// 成功
{ "success": true, "data": { /* 各接口自定义 */ } }

// 失败
{ "success": false, "code": "NOT_ELIGIBLE", "message": "不符合報名資格（限美術學會）", "data": null }
```

错误码：`INVALID_ACTION` `INVALID_PARAM` `AUTH_FAILED` `NOT_AUTHORIZED` `NOT_ELIGIBLE` `ALREADY_REGISTERED` `REG_CLOSED` `EVENT_STARTED` `NOT_FOUND` `CONFLICT` `NOT_REGISTERED` `VALIDATION_ERROR` `SERVER_ERROR`

**请求方式**
- 读接口：`GET {BASE}?action=xxx&其他参数=…`（参数需 URL 编码）
- 写接口：`POST {BASE}`，body 为 JSON 字符串，`Content-Type: text/plain;charset=utf-8`（绕过 GAS 的 CORS 预检），body 内必须含 `action`。
- GAS 的 Web App URL 形如 `https://script.google.com/macros/s/AKfy…/exec`（前端直接用，不做重定向）。
- mock server 地址 `http://127.0.0.1:8787/api`。

---

## 3. API 契约

### 3.1 `login` (POST)
请求 `{"action":"login","userID":"S2201","password":"student123"}`
成功 data：`{"user": {userID,name,role,email,class,club,grade,isOfficer}, "now":"2026-10-18 13:40"}`
失败：`AUTH_FAILED`「帳號或密碼錯誤」。

### 3.2 `getEvents` (GET)
`?action=getEvents&userID=S2201&sort=time`（`sort`: `time`=按活动开始升序，默认；`latest`=按 CreatedAt 降序）
data：`{"now":"…","events":[EventView…]}`，`EventView` = Events 全部字段 + 计算字段：
```jsonc
{
  "eventID":"20261020a","name":"旅行日介紹工作坊","category":"學術","location":"禮堂",
  "regStart":"2026-10-10 08:00","regEnd":"2026-10-19 18:00",
  "eventStart":"2026-10-20 09:00","eventEnd":"2026-10-20 12:00",
  "eligibleClasses":"ALL","eligibleClubs":"ALL","eligibleGrades":"ALL",
  "requireOfficer":false,"maxQuota":60,"hostID":"T001","hostName":"李老師",
  "description":"…","status":"Active","createdAt":"2026-10-01 09:00",
  "registeredCount":3,        // Confirmed 人数
  "waitlistCount":0,          // Waitlist 人数
  "remaining":57,             // maxQuota=0 时为 null（不限）
  "myStatus":"Confirmed",     // null | Confirmed | Waitlist | Cancelled
  "isEligible":true,          // 当前 userID 是否符合资格
  "eligibleReason":"",        // 不符合原因，如「限 S5,S6」「限美術學會」「僅限幹事」
  "hasConflict":false,        // 与当前用户已 Confirmed 的其他活动是否撞期
  "isFull":false,             // remaining===0
  "isRegOpen":true            // 当前时间在报名窗口内
}
```
> 无 userID 时 `myStatus=null`、`isEligible=true`、`hasConflict=false`。

### 3.3 `getEvent` (GET)
`?action=getEvent&eventID=20261020a&userID=S2201` → data `{"event": EventView}`；不存在 → `NOT_FOUND`。

### 3.4 `getCalendarData` (GET)
`?action=getCalendarData&userID=S2201`
data：
```jsonc
{
  "holidays":[{"date":"2026-10-01","name":"國慶日"}],
  "events":[{"eventID":"20261020a","name":"…","start":"2026-10-20 09:00","end":"2026-10-20 12:00","location":"禮堂","category":"學術","status":"Active",
             "type":"host"}]   // host=我主持(老师蓝) joined=我已报名(绿) other=其他(灰)
}
```
`type` 优先级：`host` > `joined` > `other`；`joined` 含 Confirmed 与 Waitlist。

### 3.5 `registerEvent` (POST)
请求 `{"action":"registerEvent","eventID":"20261020a","userID":"S2201","confirm":false}`
逻辑顺序（严格按序，命中即返回）：
1. 活动存在且 `Status=Active`，否则 `NOT_FOUND`。
2. 资格校验：`EligibleClasses/Clubs/Grades`（`ALL` 跳过）、`RequireOfficer` → 不符 `NOT_ELIGIBLE`。
3. 已报名且状态非 Cancelled → `ALREADY_REGISTERED`。
4. 当前时间 < RegStart → `REG_CLOSED`「報名尚未開始」；> RegEnd → `REG_CLOSED`「報名已截止」。
5. 活动已开始（now > EventStart）→ `EVENT_STARTED`。
6. 撞期检查：该用户在同一天（`EventStart` 日期相同）已有 Confirmed 且 EventID 不同的活动，且 `confirm !== true` → `CONFLICT`，`data:{"conflicts":[{"eventID","name","eventStart","eventEnd"}]}`。
7. 名额：`Confirmed` 数 < `MaxQuota`（或 MaxQuota=0）→ `Confirmed`；否则 → `Waitlist`。
8. 写表（若存在该用户该活动的 Cancelled 旧记录，则复用该行更新 Status/RegTime）。
成功 data：`{"status":"Confirmed","registration":{"regID","eventID","userID","status","regTime"}}`（候补时 status=`Waitlist`，message 提示「名額已滿，已加入候補名單」）。

### 3.6 `cancelRegistration` (POST)
请求 `{"action":"cancelRegistration","eventID":"…","userID":"…"}`
逻辑：把自己 Confirmed/Waitlist 记录改 `Cancelled`；若原为 Confirmed，取该活动 Waitlist 中 `RegTime` 最早者改为 `Confirmed` 并（GAS 环境）发邮件通知。
成功 data：`{"promoted":{"userID":"S2203","name":"張大文"} | null}`
未报名 → `NOT_REGISTERED`。

### 3.7 `manageEvent` (POST)
请求：`{"action":"manageEvent","userID":"T001","mode":"create"|"update"|"cancel","event":{…}}`；`cancel` 时只需 `{"eventID":"…"}`。
权限：`Teacher`/`Admin`；Teacher 只能操作 `HostID` 为自己的活动（Admin 不限），否则 `NOT_AUTHORIZED`。
校验（不通过 → `VALIDATION_ERROR`，message 指明字段）：
- Name/Location/EventStart/EventEnd 必填；RegStart<RegEnd<EventStart<EventEnd；MaxQuota 为 ≥0 整数；HostID 默认 = 操作者（Admin 可指定）。
成功 data：`{"eventID":"20261020a"}`（create 时由服务端生成，规则见 1.2）。

### 3.8 `getParticipantList` (GET)
`?action=getParticipantList&eventID=…&userID=T001` → data：
```jsonc
{"event":EventView,
 "confirmed":[{"regID","userID","name","class","grade","regTime","attended"}],
 "waitlist":[{"regID","userID","name","class","grade","regTime"}]}
```
权限同 3.7（Teacher/Admin）。

### 3.9 `markAttendance` (POST)
请求 `{"action":"markAttendance","eventID":"…","userID":"T001","targetUserID":"S2201","attended":"Yes"}`（`attended` 可 `Yes`/`No`，缺省 `Yes`）
成功 data：`{"eventID","targetUserID","attended":"Yes"}`。权限同 3.7；目标无 Confirmed 记录 → `NOT_REGISTERED`。

### 3.10 `getDashboardStats` (GET)
`?action=getDashboardStats&userID=T001` → data：
```jsonc
{"totals":{"events":10,"activeEvents":9,"registrations":24,"confirmed":20,"attended":6,
           "attendanceRate":30.0,"          // attended/confirmed*100，保留1位小数
           "users":8,"students":5},
 "byClass":[{"class":"5A","count":3}],      // 按学生班级统计参与人次
 "byCategory":[{"category":"學術","count":4,"registrations":9}],
 "byEvent":[{"eventID","name","confirmed","waitlist","attended"}]}
```

### 3.11 `getUsers` (GET) —— 仅 Admin
`?action=getUsers&userID=U001` → data `{"users":[{"userID","name","role","email","class","club","grade","isOfficer"}]}`（不返回 Password）。

### 3.12 `updateUserRole` (POST) —— 仅 Admin
`{"action":"updateUserRole","userID":"U001","targetUserID":"S2203","role":"Teacher"}` → data `{"userID":"S2203","role":"Teacher"}`；role 非法 → `VALIDATION_ERROR`。

### 3.13 `health` (GET)
`?action=health` → `{"success":true,"data":{"ok":true,"time":"…","version":"1.0"}}`

### 3.14 邮件（GAS 定时触发器，非 HTTP）
每天 08:00：查当天有活动的 Events（Status=Active），遍历其 Confirmed 且 `Attended != Yes` 的报名者，`MailApp.sendEmail` 发提醒（含活动名/时间/地点）。同时把 `EventEnd` 已过且 `Status=Active` 的活动改为 `Archived`（或保持 Active，二选一实现，注释说明）。另：`setupDatabase()` 一次性函数用于建表 + 写种子数据。

---

## 4. 前端共享层（Lead 提供，勿改）

### 4.1 `assets/js/api.js`
```js
window.API = {
  baseURL,                              // 自动：localhost→http://127.0.0.1:8787/api，否则 GAS_URL；可被 localStorage.ces_api_base 覆盖
  request(action, params, method),      // Promise<data>；失败 reject(Error{code,data,message})
  // 语义封装（全部返回 Promise<data>）：
  health(), login(userID,password),
  getEvents({userID, sort}), getEvent(eventID, userID), getCalendarData(userID),
  registerEvent(eventID, userID, confirm), cancelRegistration(eventID, userID),
  manageEvent(userID, mode, event), getParticipantList(eventID, userID),
  markAttendance(eventID, userID, targetUserID, attended),
  getDashboardStats(userID), getUsers(userID), updateUserRole(userID, targetUserID, role)
};
```
错误用法：`API.registerEvent(...).catch(err => { if (err.code === 'CONFLICT') { err.data.conflicts ... } })`。

### 4.2 `assets/js/auth.js`
```js
window.CES_AUTH = {
  getUser(),                 // 读 localStorage.ces_user，无则 null
  requireLogin(roles),       // 未登录跳 login.html?next=…；角色不符跳 dashboard.html；返回 user
  login(userID, password),   // 调 API.login，写 localStorage.ces_user，返回 user
  logout(),                  // 清 localStorage，跳 login.html
  isRole(...roles)
};
window.CES_UI = {
  renderNav(activePage),     // 注入到 <div id="ces-nav"></div>；activePage: 'dashboard'|'events'|'admin'|'stats'
  toast(message, type),      // type: 'success'|'danger'|'warning'|'info'，Bootstrap toast 右上角
  confirmDialog({title, body, okText, cancelText}),  // Promise<boolean>，Bootstrap modal
  fmtDT(str),                // '2026-10-20 09:00' → '2026/10/20 09:00'
  fmtDate(str), fmtTime(str),
  escapeHtml(str),
  roleLabel(role),           // Student→學生 Teacher→老師 Admin→管理員
  statusBadge(status),       // 返回 <span class="badge-status is-xxx">…</span> HTML
  qs(name),                  // 读 query 参数
  loading(el, on)            // 显示/隐藏加载态
};
```

### 4.3 页面骨架（所有页面统一）
```html
<!DOCTYPE html><html lang="zh-Hant"><head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>… · 校園活動管理系統</title>
  <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
  <link href="https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css" rel="stylesheet">
  <link href="assets/css/style.css" rel="stylesheet">
  <!-- 页面需要的 CDN：FullCalendar6 / Chart.js4 -->
</head>
<body data-page="dashboard" class="bg-body-tertiary">
  <div id="ces-nav"></div>
  <main class="ces-page container-xxl">…</main>
  <script src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js"></script>
  <script src="assets/js/api.js"></script>
  <script src="assets/js/auth.js"></script>
  <script src="assets/js/calendar.js"></script>
</body></html>
```
CDN：
- FullCalendar 6：`https://cdn.jsdelivr.net/npm/fullcalendar@6.1.15/index.global.min.js`（全局 `FullCalendar`），中文 locale：`.../locales-all.global.min.js`，`locale:'zh-tw'`。
- Chart.js 4：`https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js`。

### 4.4 CSS 类（style.css 已实现，直接用）
`ces-page` `ces-hero` `ces-toolbar` `ces-card` `ces-card-title` `ces-grid` `ces-stat-grid` `ces-stat` `ces-stat-value` `ces-stat-label` `ces-empty` `ces-loading` `.table-ces` `.badge-status.is-confirmed/.is-waitlist/.is-cancelled` `.tag` `.tag-soft` `.role-badge.role-student/.role-teacher/.role-admin` `.calendar-legend` `.legend-dot.is-holiday/.is-host/.is-joined` `.btn-ces-primary` `.section-title` `.muted` `.fc-event-host/.fc-event-joined/.fc-day-holiday` `.filter-bar` `.card-cover`。
> 不新增 `<style>` 块；确需微调时用 Bootstrap utilities（mt-3, d-flex…）。

---

## 5. 种子数据（GAS `setupDatabase()` 与 mock server 共用）

### 5.1 账号（密码均为明文）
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

### 5.3 活动（CreatedAt 均 2026-10-01 09:00，Status=Active）
| EventID | Name | Category | Location | RegStart | RegEnd | EventStart | EventEnd | Classes | Clubs | Grades | Officer | Quota | HostID |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 20260925a | 中秋節慶祝會 | 其他 | 禮堂 | 2026-09-10 08:00 | 2026-09-20 18:00 | 2026-09-25 15:00 | 2026-09-25 17:00 | ALL | ALL | ALL | FALSE | 100 | T002 |
| 20261020a | 旅行日介紹工作坊 | 學術 | 禮堂 | 2026-10-10 08:00 | 2026-10-19 18:00 | 2026-10-20 09:00 | 2026-10-20 12:00 | ALL | ALL | ALL | FALSE | 60 | T001 |
| 20261020b | 圖書館導賞 | 學術 | 圖書館 | 2026-10-10 08:00 | 2026-10-19 18:00 | 2026-10-20 14:00 | 2026-10-20 15:30 | ALL | ALL | ALL | FALSE | 30 | T002 |
| 20261021a | 園藝工作坊（候補示範） | 其他 | 校園花園 | 2026-10-10 08:00 | 2026-10-20 18:00 | 2026-10-21 15:00 | 2026-10-21 17:00 | ALL | ALL | ALL | FALSE | 2 | T001 |
| 20261022a | 美術學會寫生比賽 | 藝術 | 校園花園 | 2026-10-12 08:00 | 2026-10-21 23:59 | 2026-10-22 14:00 | 2026-10-22 17:00 | ALL | 美術學會 | ALL | FALSE | 20 | T001 |
| 20261024a | 義工團老人院探訪 | 服務 | 安老院（校外） | 2026-10-12 08:00 | 2026-10-22 18:00 | 2026-10-24 09:00 | 2026-10-24 12:00 | ALL | 義工團 | ALL | FALSE | 15 | T001 |
| 20261028a | 籃球友誼賽 | 體育 | 籃球場 | 2026-10-15 08:00 | 2026-10-26 18:00 | 2026-10-28 15:30 | 2026-10-28 17:30 | ALL | 體育學會 | ALL | FALSE | 30 | T002 |
| 20261031a | 萬聖節派對 | 其他 | 學生活動中心 | 2026-10-15 08:00 | 2026-10-29 18:00 | 2026-10-31 18:00 | 2026-10-31 21:00 | ALL | ALL | ALL | TRUE | 30 | T001 |
| 20261103a | 升學講座 | 講座 | 禮堂 | 2026-10-15 08:00 | 2026-11-01 18:00 | 2026-11-03 14:00 | 2026-11-03 16:00 | ALL | ALL | S5,S6 | FALSE | 200 | T002 |

### 5.4 报名（RegTime 递增，Attended 用于统计）
| EventID | UserID | Status | Attended | RegTime |
|---|---|---|---|---|
| 20260925a | S2201 | Confirmed | Yes | 2026-09-11 09:00 |
| 20260925a | S2202 | Confirmed | Yes | 2026-09-11 10:00 |
| 20260925a | S2204 | Confirmed | No | 2026-09-12 09:00 |
| 20261020a | S2201 | Confirmed | No | 2026-10-11 09:00 |
| 20261020a | S2202 | Confirmed | No | 2026-10-11 10:00 |
| 20261021a | S2201 | Confirmed | No | 2026-10-11 11:00 |
| 20261021a | S2202 | Confirmed | No | 2026-10-11 12:00 |
| 20261021a | S2203 | Waitlist | No | 2026-10-11 13:00 |
| 20261022a | S2201 | Confirmed | No | 2026-10-13 09:00 |
| 20261028a | S2203 | Confirmed | No | 2026-10-16 09:00 |
> 冲突演示：S2201 已报名 20261020a（09:00-12:00），再报 20261020b（14:00-15:30）应触发 `CONFLICT`。
> 候补演示：20261021a 名额 2 已满，S2203 在 Waitlist；S2201 取消后 S2203 自动升为 Confirmed。

---

## 6. 各页面验收要点（详细需求见 `方案.txt` 与 SBA PPT）

- **login.html**：账号密码 → `CES_AUTH.login` → 跳 `dashboard.html`（或 `?next=`）；错误提示；回车提交；显示测试账号提示卡。
- **dashboard.html**：`requireLogin()`；FullCalendar 月视图（`locale:'zh-tw'`，红日 `fc-day-holiday`、主持蓝、参加绿），下方「即將舉行的活動」列表；点击事件跳 `event_detail.html?id=…`。
- **events.html**：三个 Tab（全部 / 符合資格 / 已參加）+ 搜索 + 排序 + 卡片列表（名称、时间、地点、分类、名额进度、报名状态）+ 快速报名（撞期弹确认）。
- **event_detail.html**：`?id=` 取详情；信息表；报名/取消/候补按钮按状态渲染；撞期二次确认；名额与资格提示；返回列表。
- **admin.html**：`requireLogin(['Teacher','Admin'])`；活动管理（新增/修改/取消，modal 表单 + 前端校验）、报名管理（选活动 → 两表 + 点名）、权限管理（仅 Admin）。
- **stats.html**：`requireLogin(['Teacher','Admin'])`；4 张统计卡 + 饼图（出席/缺席）+ 柱状图（各班级参与人次）+ 活动明细表。

---

## 7. v1.1 變更（必須參加 / 資格選項化 / 點名時序）

> 本節優先於前文；未提及部分維持不變。修改範圍：`2-backend/01~07*.gs`、`4-local-demo/server.js`、`1-frontend/admin.html`、`assets/js/admin.js`、`assets/js/{event,calendar}.js`、`assets/css/style.css`、`3-docs/*`。

### 7.1 `Events` 新增列（追加在 Q 之後，不影響既有 A–Q 欄位）
| 列 | 字段 | 说明 |
|---|---|---|
| R | IsMandatory | `TRUE` = 必須參加（老師點名、自動報名）；`FALSE` = 自願報名。舊資料缺列一律視為 `FALSE`。 |

### 7.2 資格選項白名單（前後端共用，禁止自由輸入）
```js
CLASS_OPTIONS = ['1A','1B','1C','1D','2A','2B','2C','2D','3A','3B','3C','3D',
                 '4A','4B','4C','4D','5A','5B','5C','5D','6A','6B','6C','6D'];
GRADE_OPTIONS = ['S1','S2','S3','S4','S5','S6'];
CLUB_OPTIONS  = ['學生會','美術學會','體育學會','音樂學會','戲劇學會',
                 '義工團','圖書館學會','科學學會','環保學會','攝影學會'];
```
- `EligibleClasses` / `EligibleGrades` / `EligibleClubs` 只接受 `ALL`、空字串（=ALL）或白名單值逗號串。
- `manageEvent` 校驗：含非法值 → `VALIDATION_ERROR`，message 指出非法值（例：「允許班級含無效值：12」）。

### 7.3 EventView 增量
`getEvents`、`getEvent`、`getCalendarData`、`getParticipantList` 回傳的活動物件全部追加：
- `isMandatory: boolean`
- `started: boolean`（`now >= EventStart`）

### 7.4 `manageEvent` 增量
- 請求 `event` 物件追加 `isMandatory: boolean`。
- create/update 保存成功後：若 `isMandatory === true`，為「所有符合資格、且尚無有效報名（非 Cancelled）」的學生自動建立 `Confirmed` 報名（RegTime = 當前時間，Attended = `No`）；成功 data 追加 `"autoEnrolled": <number>`。

### 7.5 `cancelRegistration` 增量
活動 `IsMandatory = TRUE` → 錯誤碼 `MANDATORY_EVENT`，message「必須參加的活動不可取消報名，請聯絡負責老師」。

### 7.6 `markAttendance` 增量
校驗順序：權限 → 活動存在且 Active → **`now < EventStart` → `EVENT_NOT_STARTED`（「活動尚未開始，不能點名」）** → 目標 Confirmed 報名存在。
錯誤碼表追加：`MANDATORY_EVENT`、`EVENT_NOT_STARTED`。

### 7.7 `getDashboardStats` 增量
- `totals` 追加 `startedEvents`（EventStart ≤ now 的 Active 活動數）、`pendingEvents`（未開始數）。
- `totals.attendanceRate` 只統計「已開始活動」的 Confirmed：`attended / confirmedInStartedEvents * 100`，1 位小數，分母 0 → `0`。
- `byEvent[]` 追加 `started: boolean`、`isMandatory: boolean`、`attendanceRate: number|null`（未開始 → `null`）。

### 7.8 種子資料增量
- `20260925a 中秋節慶祝會`：`IsMandatory = TRUE`；補齊全部 5 位學生自動報名（新增 `20260925a S2203 Confirmed No 2026-09-12 10:00`、`20260925a S2205 Confirmed No 2026-09-12 11:00`）。
- 新增第 10 個活動 `20261019a 升旗禮（必須參加示範）`：類別 `其他`、地點 `操場`、RegStart `2026-10-15 08:00`、RegEnd `2026-10-18 18:00`、EventStart `2026-10-19 08:00`、EventEnd `2026-10-19 08:30`、Classes/Clubs/Grades 全 `ALL`、RequireOfficer `FALSE`、MaxQuota `0`、HostID `T001`、IsMandatory `TRUE`、CreatedAt `2026-10-01 09:00`。
- 為 `20261019a` 寫入 5 筆自動報名：`S2201` 09:00、`S2202` 09:01、`S2203` 09:02、`S2204` 09:03、`S2205` 09:04（皆 Confirmed / No，日期 2026-10-16）。
- 其餘 8 個活動 `IsMandatory = FALSE`；活動總數 10 個。
- `setupDatabase()` 寫入 Events 時 R 欄填 `TRUE`/`FALSE`；既有表若缺 R 欄標題則自動補上。

### 7.9 共享 CSS 類（Lead 在 `style.css` 提供，直接使用）
| 類 | 用途 |
|---|---|
| `.badge-mandatory` | 紅色「必須參加」徽章（表格、卡片、詳情頁） |
| `.chip-group` + `.chip-option`（內含 `<input type="checkbox">`） | 後台資格多選（班級/年級/學會） |
| `.fc-event-mandatory` | 日曆「必須參加」事件配色 |
| `.text-pending` | 灰字「活動尚未開始」提示 |

---

## 8. v1.2 變更（第二輪導師回饋）

> 與第 7 節衝突時，以本節為準；本節未提及的部分沿用第 7 節與前文。

### 8.1 報名只限學生（`registerEvent` / `cancelRegistration`）

- 校內活動是**學生**的報名行為，教師／管理員只負責開活動與點名，不參與報名。
- 兩支 API 在「使用者存在」檢查之後、其他業務檢查之前，加入角色檢查：

  ```
  if (user.role !== 'Student') → 錯誤碼 ROLE_NOT_ALLOWED
     message「只有學生可以報名活動（教師／管理員帳號不需報名）」
  ```

- 錯誤碼表追加 `ROLE_NOT_ALLOWED`。
- 檢查順序（`registerEvent`，其餘不變）：1 活動存在且 Active → **1.5 角色必須為 Student** → 2 資格 → 3 重複報名 → 4 報名窗口 → 5 已開始 → 6 撞期 → 7 名額／候補 → 8 寫表。
- `cancelRegistration` 順序：使用者存在 → **角色必須為 Student** → 活動存在 → 必須參加（`MANDATORY_EVENT`）→ 有效報名存在（`NOT_REGISTERED`）→ 取消。
- 既有種子資料沒有任何教師報名，故不需要資料遷移；若角色由 Student 改成 Teacher 而仍有報名，該筆報名保留但不應再操作（記入已知限制）。

### 8.2 新增 action：`previewEligibility`（GET）

用途：後台資格 chips 變更時，即時顯示「這樣設定會有多少學生符合」，同時把 AND/OR 語意講清楚。

- 請求：`?action=previewEligibility&userID=T001&classes=1A,1B,1C&grades=S1&clubs=美術學會&requireOfficer=false`
  - `classes` / `grades` / `clubs`：逗號分隔；空字串或 `ALL` 代表該欄「不限」。
  - `requireOfficer`：`true` / `false`（預設 false）。
- 權限：`requireOperator_(userID, ['Teacher','Admin'])`，否則 `NOT_AUTHORIZED`。
- 驗證：三組值必須在白名單內（同 `manageEvent`），非法值 → `VALIDATION_ERROR`（訊息同 7.2）。
- 成功 `data`：

  ```json
  {
    "count": 3,
    "students": [
      { "userID": "S2201", "name": "王小明", "className": "5A", "grade": "S5", "clubs": ["美術學會","義工團"] }
    ],
    "rule": { "classes": ["1A","1B","1C"], "grades": ["S1"], "clubs": "ALL", "requireOfficer": false },
    "text": "符合條件學生共 3 人"
  }
  ```

  - `students` 最多回 20 人（只含 `Role = Student`）。
  - `count` 為符合人數總數；0 人時 `students` 為空陣列。
- **資格語意（前端必須在 UI 明說）**：同一欄內多選＝「符合其中任一項即可」（OR）；不同欄之間＝「必須同時符合」（AND）。例如勾「1A,1B,1C」＋年級「S1」，因 1A/1B/1C 的學生本來就是 S1，結果等於 1A,1B,1C 全部；若勾「1A,1B,1C」＋年級「S2」，交集為空 → `count = 0`，前端必須顯示警告「目前沒有學生符合，這個活動將無人可報名」。

### 8.3 `getDashboardStats` 增量：`attendance`（出席情況的統計口徑）

第 7.7 節的 `totals.attendanceRate` 只計已開始活動，但前端「出席情況」圓餅圖原本用 `totals.confirmed - totals.attended`，把**未開始活動的報名**也算成「未出席」，於是 17 人確認只出席 2 人時顯示「未出席 15 人」。本版新增明確的 `attendance` 物件，前端圓餅圖只能用它。

- `data.totals` 追加：

  ```json
  "attendance": {
    "scope": "started",
    "eventCount": 1,
    "eventNames": ["中秋節慶祝會"],
    "confirmed": 5,
    "attended": 2,
    "absent": 3,
    "rate": 40.0
  }
  ```

  - 只計 `Status = Active` 且 `EventStart <= now` 的活動，其 `Confirmed` 報名。
  - `absent = confirmed - attended`；`rate = attended / confirmed * 100`（1 位小數），`confirmed = 0` → `rate = 0`。
  - `totals.confirmed` / `totals.attended` 維持原語意（全站、含未開始活動），供活動明細表使用；**圓餅圖改用 `attendance`**。
- 前端圓餅圖標題改「已開始活動的出席情況」，副標顯示納入的活動數（例如「納入 1 場已開始活動：中秋節慶祝會」）。

### 8.4 前端行為（非學生帳號）

- `Role !== 'Student'` 時：活動列表、日曆「即將舉行」、詳情頁的「報名／快速報名／報名候補／取消報名」一律不渲染。
- 詳情頁報名狀態卡改顯示灰字提示：「教師／管理員帳號不參與學生報名，負責老師可在後台管理名單與點名。」
- 後端仍會擋（`ROLE_NOT_ALLOWED`），前端只是不要顯示無效操作。

### 8.5 後台 UI 修正

- 新增／修改活動的 Modal 必須可滾動：`modal-dialog` 加 `modal-dialog-scrollable`（或等效 `max-height` + `overflow-y:auto`），確保在 768px 以下高度的視窗仍能按到「儲存」。footer 固定可見。
- 資格 chips 每組下方說明改為：「同一欄可多選，符合任一項即可；不同欄要同時符合。不勾選＝該欄不限。」
- chips 變更後（防抖 400ms）呼叫 `previewEligibility`，在表單內顯示：「符合條件的學生：N 人（例：王小明 5A、李小花 5B）」；`N = 0` 時顯示紅色警告。

---

## 九、v1.4 變更（第三輪回饋：灰屏、報名橫幅、時間一致性）

### 9.1 `getCalendarData` 回傳新增 `now`

原本「今日」與月曆初始月份由前端各自用瀏覽器 `new Date()` 決定，和後端的報名窗口／點名時序判斷可能不一致（時區、裝置時間、測試固定時鐘都會造成差異）。v1.4 起時間只有一個來源：後端。

- `data` 追加：

  ```json
  {
    "holidays": [{ "date": "2026-10-01", "name": "國慶日" }],
    "events": [{ "eventID": "20261019a", "name": "升旗禮", "start": "2026-10-19 08:00", "end": "2026-10-19 08:30", "isMandatory": true }],
    "now": "2026-10-18 09:00"
  }
  ```

  - `now` 字串格式同全站：`YYYY-MM-DD HH:mm`。
  - 前端 `calendar.js` 以 `now` 解析出 `clockDate()`，供主頁「今日」、FullCalendar `initialDate`（決定打開哪一個月）使用；`now` 缺失時才退回瀏覽器時間。
  - GAS 與 mock server 都必須回這個欄位（GAS 需重新部署才會生效）。

### 9.2 前端 UX 規範：操作結果用「頁面橫幅」而非小 toast

- 報名成功／加入候補／取消報名 → 呼叫 `CES_UI.banner(message, type, { link })`，在**導覽列正下方**顯示全寬橫幅：
  - 成功 `type='success'`（綠色）、候補 `'warning'`（琥珀色）、錯誤維持 toast（避免遮蔽內容）。
  - 內容含圖示、訊息、可選連結（`opts.link`，本專案用「查看我的活動」）、右側關閉鈕。
  - 預設 5.2 秒自動收起、附進度條；滑鼠移入暫停計時；`role="status" aria-live="polite"`。
  - 手機（375px）滿版且不得撐寬頁面。
- 錯誤訊息（`handleActionError`）仍用 toast，避免打斷正在填寫的表單。

### 9.3 圖層（z-index）階梯（前端必須遵守，否則會出現「灰屏卡住」）

| 元素 | z-index | 說明 |
| --- | --- | --- |
| `.ces-navbar` / `.navbar.sticky-top` | 1030 | 導覽列 |
| `.ces-banner-host` | 1045 | 報名結果橫幅（在導覽列下方，不遮住導覽列） |
| `.modal-backdrop` | 1050 | 彈窗遮罩（必須低於 `.modal`） |
| `.modal` | 1055 | 彈窗本體 |
| `.toast-container` / `.ces-toast-wrap` | 1090 | 小提示 |

> 事故記錄：v1.3 曾把 `.modal`、`.modal-backdrop`、`.toast-container` 一起設成 `z-index: 1050`。Bootstrap 把遮罩插在 body 尾端（彈窗之後），同層時後者蓋前者 → 整個彈窗變成灰色、完全點不到（GitHub Pages 上一樣）。v1.4 改回上表階梯，e2e 以 `document.elementFromPoint(彈窗中心)` 斷言命中彈窗內部，並用 CDP 真實滑鼠點 chips 驗證可互動。

### 9.4 本機 mock 的固定時鐘（`CES_NOW`）

- 只用於 `4-local-demo/server.js`：`$env:CES_NOW='2026-10-18 09:00'; node 4-local-demo\server.js`。
- 影響 `nowStr()` / `nowStamp()`（即報名窗口、活動是否開始、點名時序、統計口徑、`getCalendarData.now`）。
- 未設定時跟隨系統時鐘；GAS 版本沒有此變數。測試腳本一律搭配 `CES_NOW='2026-10-18 09:00'` 執行以確保結果可重現。
---

## 十、v1.5 變更（活動篩選）

> v1.5 **沒有變更任何後端 API**（純前端功能），因此 GAS **不必重新部署**；mock server 版本仍為 1.4。

### 10.1 活動列表的多維篩選（`events.html`）

全部在前端完成（`1-frontend/assets/js/event.js` → `listState` / `matchFilters` / `sortEvents`），不新增 API 參數：

| 控制項 | id | 型別 | 說明 |
| --- | --- | --- | --- |
| 類別 | `#filterCategory` | `<select>` | 由目前載入的活動動態產生（`全部類別` 為空值） |
| 地點 | `#filterLocation` | `<select>` | 同上（`全部地點`） |
| 活動日期（起） | `#filterFrom` | `<input type="date">` | 與 `eventStart` 的前 10 碼（`YYYY-MM-DD`）比較，含當日 |
| 活動日期（迄） | `#filterTo` | `<input type="date">` | 同上；起 > 迄時自動對齊 |
| 清除篩選 | `#filterReset` | `<button>` | 同時清空關鍵字、類別、地點、日期與排序 |
| 生效提示 | `#filterActiveHint` | `<div>` | 有任一篩選時顯示「已套用篩選」 |

排序（`#sortSelect`）在前端處理，選項值：

| value | 顯示 | 規則 |
| --- | --- | --- |
| `time` | 時間（近→遠） | `eventStart` 升冪 |
| `timeDesc` | 時間（遠→近） | `eventStart` 降冪 |
| `eligDesc` | 資格（大範圍→小範圍） | 資格覆蓋率降冪 |
| `eligAsc` | 資格（小範圍→大範圍） | 資格覆蓋率升冪 |
| `latest` | 最新（新建立優先） | `createdAt` 降冪 |

**資格覆蓋率（`eligibilityBreadth`）**：以「該活動有多少比例的學生符合」近似，0–1，越大越寬鬆。

```
ratio = 1
若 eligibleClasses 有限制 → ratio *= min(1, 班級數 / 24)
若 eligibleGrades  有限制 → ratio *= min(1, 年級數 / 6)
若 eligibleClubs   有限制 → ratio *= min(1, 學會數 / 10)
若 requireOfficer          → ratio *= 0.25
```

> 白名單上限（24／6／10）與契約 7.2 一致；`ALL`／空字串視為該欄不限。

### 10.2 點名頁的活動選擇器（`admin.html` → 報名與點名）

| 控制項 | id | 說明 |
| --- | --- | --- |
| 關鍵字 | `#attFilterKeyword` | 比對活動名稱／編號／地點／類別 |
| 狀態篩選 | `#attStatusFilter`（`data-status` = `all`／`live`／`upcoming`／`ended`） | 純前端過濾 |
| 符合數量 | `#attFilterCount` | 「符合 N / 共 M 個活動」 |
| 活動下拉 | `#participantSelect` | 依狀態用 `<optgroup>` 分組，選項文字前綴 `【進行中】`／`【未進行】`／`【已結束】` |
| 狀態徽章 | `#participantStatusBadge` | `.tag-status.is-live`／`.is-upcoming`／`.is-ended` |

**狀態判定**（以 `getEvents` 回傳的 `now` 與活動時間比較）：

| 狀態 | 條件 | 徽章樣式 |
| --- | --- | --- |
| 進行中 `live` | `eventStart <= now <= eventEnd` | `.tag-status.is-live`（綠） |
| 未進行 `upcoming` | `now < eventStart` | `.tag-status.is-upcoming`（橙） |
| 已結束 `ended` | `now > eventEnd` | `.tag-status.is-ended`（灰） |

> 「已開始但未結束」仍可點名；「未進行」維持 v1.1 的鎖定（`.lock-note`）。
---

## 十一、v1.6 变更（密码杂凑 / 不再存明文）

> **需要重新部署**：`2-backend/07_Utils.gs`、`02_Auth.gs` 有改动，且 `Users` 表多了两列。
> 升级步骤：①黏贴新 `.gs` → ②执行一次 `setupDatabase()`（自动补表头 `PasswordHash`/`Salt`）或直接执行 `migratePasswords()` → ③重新部署 Web App（新版本）→ ④`?action=health` 应回 `1.6`。

### 11.1 数据结构

`Users` 表新增两列（列序在最后，旧表由表头自动修复补上）：

| 列 | 字段 | 内容 |
| --- | --- | --- |
| J | PasswordHash | `SHA-256(Salt + ":" + 密码)` 的 64 字小写 hex |
| K | Salt | 32 字 hex 随机盐（每个用户独立） |

`Password` 列保留但会清空（仅用于迁移旧资料）。任何 API 都**不会**回传 `Password` / `PasswordHash` / `Salt`。

### 11.2 `login`

- 验证方式：`constantTimeEquals_(hashPassword_(输入密码, user.salt), user.passwordHash)`。
- 旧资料（只有明文 `Password`）仍可登录，且**登录成功后会立即自动升级**为杂凑（对使用者无感）。
- 账号不存在或密码错误一律回 `AUTH_FAILED`（「帳號或密碼錯誤」），避免账号枚举。

### 11.3 密码迁移（运维脚本，非 API）

```javascript
// 在 GAS 编辑器选择 migratePasswords → 执行
migratePasswords();   // 回传「已遷移 N 筆，跳過 M 筆（無明文密碼）」
```

- 可重复执行：已迁移（`Password` 为空）的用户会被跳过。
- 迁移后 `Password` 全部为空，`PasswordHash`/`Salt` 齐全。

### 11.4 相容性

| 项目 | 说明 |
| --- | --- |
| 旧前端 | 不需要改（登录 API 的请求/回应格式不变） |
| 旧资料 | 不需停机：执行 `migratePasswords()` 即可，或让用户下次登录时自动升级 |
| 测试辅助 | mock server 新增 `?action=__dbcheck`（仅本机，回传 `plaintextPasswords` / `hashedUsers` / 样本长度） |
| 版本 | `health` 回 `"1.6"`；mock 启动横幅同 |
---

## 十二、v1.7 变更（隐私同意 / 登录锁定 / 超时登出）

### 12.1 隐私政策同意（强制）

`login` 新增参数 `agreePrivacy`（布尔）：

| 情况 | 结果 |
| --- | --- |
| `agreePrivacy === true` | 继续验证账号密码 |
| 缺省／`false` | `{"success":false,"code":"PRIVACY_NOT_ACCEPTED","message":"請先閱讀並同意《隱私政策》才能登入"}` |

- 前端：`login.html` 新增 `#agreePrivacy` 勾选框（链接 `privacy.html`），未勾选时**不发送请求**，显示 `#privacyError`；勾选状态记在 `localStorage.ces_privacy_agreed`，仅用于减少重复勾选。
- 后端在 `login_` 内**再次检查**，前端绕过也无效。
- 隐私政策网页：`1-frontend/privacy.html`；文档：`3-docs/13_隐私政策.md`。

### 12.2 账号正規化

| 字段 | 规则 |
| --- | --- |
| `userID` | `String(...).trim().toUpperCase()` 后比对（前后空白忽略、不分大小写） |
| `password` | **原样比对，不 trim**（前导／尾随空格视为密码的一部分） |

> 所以 `"  s2201  "` 可登录，但 `" student123"` 不可登录。

### 12.3 登录失败锁定

| 参数 | 值 |
| --- | --- |
| 最大失败次数 | 5（`LOGIN_MAX_FAIL`） |
| 锁定时长 | 15 分钟（`LOGIN_LOCK_MINUTES`） |
| 存储 | GAS：`CacheService.getScriptCache()`（TTL 30 分钟）；mock：进程内 `Map` |

响应：

- 失败（未达门槛）：`{"success":false,"code":"AUTH_FAILED","message":"帳號或密碼錯誤","data":{"attempts":N}}`
- 第 5 次失败：`data` 追加 `{"locked":true,"remainMinutes":15}`
- 锁定期间（即使密码正确）：`{"success":false,"code":"ACCOUNT_LOCKED","message":"登入失敗次數過多，請 15 分鐘後再試","data":{"attempts":5,"locked":true,"remainMinutes":15}}`
- 登录成功会清零计数。

### 12.4 超时自动登出（前端）

| 参数 | 值 |
| --- | --- |
| 无操作阈值 | 30 分钟（`CES_AUTH.IDLE_MINUTES`） |
| localStorage | `ces_login_at`（登录时间）、`ces_last_active`（最近操作，15 秒节流更新） |
| 行为 | `CES_AUTH.requireLogin()` 发现超时 → 清除会话 → 跳 `login.html?expired=1&next=…`，登录页显示「登入已逾時（30 分鐘無操作），請重新登入。」 |
| API 侧 | `api.js` 每次请求成功后调用 `CES_AUTH.touch()`，因此「有在操作」会续期 |

### 12.5 新增错误码

| code | HTTP | 含义 |
| --- | --- | --- |
| `PRIVACY_NOT_ACCEPTED` | 200（信封失败） | 未同意隐私政策 |
| `ACCOUNT_LOCKED` | 200（信封失败） | 账号因连续失败被锁定 |

### 12.6 调试用 action（仅 mock server）

| action | 说明 |
| --- | --- |
| `__unlock` | 清除某账号的失败计数（参数 `userID`），供测试与演示使用；GAS 端不提供 |

### 12.7 部署注意

- GAS：**需要重新部署**（`02_Auth.gs`、`07_Utils.gs` 有改动；`Users` 表结构未变，不必重跑 `setupDatabase()`）；`health` 应显示 `1.7`。
- 前端：更新 `1-frontend`（`login.html`、`privacy.html`、`auth.js`、`api.js`）。
---

## 十三、v1.8 变更（CSV 匯出、家長通知接口、無障礙與權限修正）

### 13.1 `exportReport`（GET，Teacher／Admin）

| 參數 | 必填 | 說明 |
| --- | --- | --- |
| `userID` | ✅ | 操作者 |
| `type` | ✅ | `participants`（活動名單）／`events`（活動統計） |
| `eventID` | `participants` 時必填 | 活動編號 |

回應（`data`）：

```json
{
  "filename": "20261020a_出席名單_20261018.csv",
  "mime": "text/csv;charset=utf-8",
  "rows": 2,
  "bytes": 178,
  "csv": "學號,姓名,班別,年級,狀態,出席狀態,報名時間\nS2201,王小明,5A,S5,已確認,未出席,2026/10/11 09:00\n...",
  "generatedAt": "2026-10-18 09:00"
}
```

- 名單欄位：`學號,姓名,班別,年級,狀態,出席狀態,報名時間`
- 統計欄位：`活動編號,活動名稱,類別,活動時間,名額,已報名,已確認,候補,已出席,出席率`
- 權限：`requireOperator_(['Teacher','Admin'])`；老師只能匯出**自己負責**的活動名單（`requireHostOrAdmin_`）
- 錯誤：`NOT_AUTHORIZED`／`VALIDATION_ERROR`（type 白名單）／`NOT_FOUND`
- 前端：`admin.html` 的「匯出 CSV」按鈕下載（`Blob` + `\uFEFF` BOM，Excel 不亂碼）

### 13.2 `notifyParents`（GET，Teacher／Admin）— 示範模式

| 參數 | 必填 | 說明 |
| --- | --- | --- |
| `userID` | ✅ | 操作者 |
| `eventID` | ✅ | 活動編號 |
| `channel` | ❌ | `email`／`sms`／`both`，預設 `email` |

回應（`data`）：`{ mode:'demo', channel, event, template:{title,body}, recipients:[{userID,studentName,parentName,email,phone(遮罩)}], sql:{statement}, log:{statement}, sent:false, note }`

- **不實際發送**（`sent:false`）；正式版由學校 SQL／eClass 提供家長聯絡方式
- 等價 SQL：`EXEC sp_get_parent_contacts @EventID = '...', @Channel = '...'`
- 電話遮罩：只顯示末 4 碼（`****4567`）
- 權限同 13.1；`channel` 非白名單 → `VALIDATION_ERROR`
- 設計說明見 `19_家校通知接口设计.md`

### 13.3 `getDashboardStats` 補上後端權限（行為變更）

v1.8 起改為 `requireOperator_(['Teacher','Admin'])`（`05_Stats.gs:30`）。學生直接呼叫會回 `NOT_AUTHORIZED`（之前沒有檢查）。

### 13.4 無障礙規範（前端）

- 每個主頁第一個焦點元素為 `a.skip-link[href="#main"]`；主要內容為 `main#main[tabindex="-1"]`
- 導覽列 `<nav aria-label="主導覽">`；漢堡選單 `aria-controls="cesNavCollapse" aria-expanded`；目前頁面 `aria-current="page"`
- 所有圖片有 `alt`；統計圖表 `role="img"` + `aria-label` + 文字摘要
- 全站 `:focus-visible` 3px `#1467b3`；`@media (prefers-reduced-motion: reduce)` 關閉動畫
- 文字對比度 ≥ 4.5:1（角色標籤實測 7.94:1）
- 錯誤提示為**文字**且 `role="alert"`（不只變色）
- 詳細的「問題 → 定義 → 解法 → 取捨」見 `16_无障碍与安全取舍.md`

### 13.5 版本與部署

- `CONFIG.VERSION = '1.8'`、mock server `VERSION = '1.8'`
- **需要重新部署 GAS**（新增 `exportReport`／`notifyParents` 兩個 action、`getDashboardStats` 權限變更）
- **不需要**重跑 `setupDatabase()`；若要示範家長通知，可在 `Parents` 工作表加測試資料（或使用 mock 內建 `PARENTS`）
- `?action=health` 應回 `"1.8"`
---

## 十四、v1.9 变更（帳號管理：新增用戶、Email 驗證碼重設密碼）

> v1.9 新增 3 個 action、**Users 表沒有新增欄位**（沿用 v1.6 的 `PasswordHash` / `Salt`）。
> 前端新增「新增用戶」「重設密碼」按鈕與 2 個彈窗；GAS 需重新部署（health 應回 `1.9`）。

### 14.1 `createUser`（POST，只限 Admin）

| 參數 | 必填 | 說明 |
| --- | --- | --- |
| `userID` | ✔ | 操作者（Admin） |
| `studentNo` | ✔ | 學生編號，可輸入 `2206` 或 `S2206`（去前導 S，須 4 位數字） |
| `role` | | `Student`（預設）／`Teacher`／`Admin` |
| `club` | | 學會（選填） |

規則：
- 姓名、班別、年級、Email、生日 **一律以學校資料庫為準**，不接受前端輸入。
- 帳號 = `S` + 學生編號；初始密碼 = `pw` + 生日 8 碼（例 `2010-03-14` → `pw20100314`），**只用來算雜湊，不落表**。
- 錯誤：`NOT_FOUND`（查無學生，附 `sql.statement`）／`ALREADY_EXISTS`／`VALIDATION_ERROR`／`NOT_AUTHORIZED`。
- 回應：`{userID, name, role, class, grade, email(遮罩), defaultPassword, note, sql:{studentLookup, insertUser}}`
  （`defaultPassword` 只在此時回傳一次）

### 14.2 `requestPasswordReset`（GET，Admin 或本人）

參數：`userID`（要重設的人）、`actorID`（操作者，預設同 `userID`）。
回應：`{userID, email(遮罩), expireMinutes:10, attemptsLeft:5, demoCode, mailSent, note, sql:{studentLookup, logReset}}`
- 正式版：`demoCode` 移除，改用 `sendMailSafe_()` 寄到學校 Email。
- 驗證碼存 `CacheService`，鍵 `reset_code_<userID>`，值是**驗證碼的雜湊**，TTL 600 秒。
- 錯誤：`NOT_FOUND`／`NOT_AUTHORIZED`（非本人且非 Admin）／`VALIDATION_ERROR`（無 Email）。

### 14.3 `confirmPasswordReset`（POST，Admin 或本人）

參數：`userID`、`actorID`、`code`（6 位數字）、`password`（新密碼，≥ 8 字元且不可等於帳號）。
- 成功：更新 `PasswordHash` / `Salt`、清空快取，回應 `{userID, note, sql:{update}}`。
- 錯誤：`CODE_EXPIRED`（過期或已用過）／`TOO_MANY_ATTEMPTS`（錯 5 次）／`VALIDATION_ERROR`（格式或驗證碼錯，附 `attemptsLeft`）／`NOT_AUTHORIZED`。

### 14.4 學校 SQL 假調用（示範）

`2-backend/10_Account.gs` 的 `lookupSchoolStudent_()` 目前用 `SCHOOL_STUDENTS_DEMO_`（2206 黃家豪 5A、2207 李美玲 5B、2208 陳志強 4A）模擬，等價 SQL：

```sql
EXEC sp_get_student_profile @StudentNo = '2206';
-- 回傳 studentNo, name, className, grade, birthday, email
```

### 14.5 部署與測試

- 重新部署 GAS（不必重跑 `setupDatabase()`；Users 表欄位不變）。
- `?action=health` 應回 `{"version":"1.10"}`。
- e2e：151 項（Chrome 與 Edge 各 151/151），其中 #133–151 為 v1.10 測試。

---

## 十五、v1.10 变更

> v1.10 是「使用者管理補齊」：新增**停用／啟用**、**軟刪除**、**批次匯入新生**，並在管理員介面加入**演示模式**。
> 需要重新部署 GAS；`Users` 表頭多一欄 `Status`（讀取時自動補上，不必重跑 `setupDatabase()`）。

### 15.1 `setUserStatus`（停用／啟用帳號）

- 權限：`Admin`
- 參數：`userID`（操作者）、`targetUserID`、`status` = `Active` | `Disabled`
- 回應：`{ userID, status, note }`
- 錯誤：
  - `VALIDATION_ERROR`「不能修改自己的帳號狀態」（不能停用自己）
  - `VALIDATION_ERROR`「系統至少要保留一位啟用中的管理員」（最後一位 Admin 不可停用）
  - `VALIDATION_ERROR`「已刪除的帳號不可再變更狀態」
- 停用後 `login` 回 `ACCOUNT_DISABLED`「此帳號已被停用，請聯絡管理員」；報名與出席紀錄保留。

### 15.2 `deleteUser`（軟刪除帳號）

- 權限：`Admin`
- 參數：`userID`、`targetUserID`
- 回應：`{ userID, status: 'Deleted', note }`
- 規則：
  - 不能刪自己（`VALIDATION_ERROR`）
  - 已刪除 → `ALREADY_DELETED`
  - 最後一位 Admin 不可刪
  - 老師仍有「啟用中」活動 → `VALIDATION_ERROR`「此老師仍有 N 個啟用中的活動，請先改派負責老師」
- 軟刪除：列仍在 `Users`（供統計與稽核），名單隱藏、登入被拒且訊息為「此帳號已刪除，請聯絡管理員」。

### 15.3 `importStudents`（批次匯入新生）

- 權限：`Admin`
- 參數：`userID`、`source` = `sql` | `csv`、`text`（每行一個學生編號，或 `studentNo,role`；以換行或 `;` 分隔；上限 50 筆）
- 回應：
  ```json
  {
    "source": "sql",
    "total": 2,
    "created": [{ "userID": "S2207", "name": "李美玲", "role": "Student", "class": "5B", "grade": "S5", "initialPassword": "pw20100702" }],
    "skipped": [],
    "errors": [],
    "note": "…",
    "sql": { "statement": "EXEC sp_get_student_profile @StudentNo IN (<每個編號>);" }
  }
  ```
- 規則：4 位數字驗證；重複帳號 → `skipped`；學校查無 → `errors`；初始密碼 `pw+生日`（只顯示一次）。

### 15.4 `Users` 第 12 欄 `Status`

| 值 | 意義 | 登入 | 名單顯示 |
| --- | --- | --- | --- |
| `Active` | 啟用中（預設、舊資料視為此值） | ✅ | 顯示 |
| `Disabled` | 已停用 | ❌ `ACCOUNT_DISABLED` | 顯示（灰徽章） |
| `Deleted` | 已軟刪除 | ❌「此帳號已刪除」 | 隱藏（只留統計） |

### 15.5 新錯誤碼

| 錯誤碼 | 觸發情境 |
| --- | --- |
| `ACCOUNT_DISABLED` | 帳號 `Status='Disabled'` 時登入 |
| `ALREADY_DELETED` | 重複刪除同一帳號 |

### 15.6 演示模式（UI 規範）

- 開關：管理員介面 `#demoModeToggle`；狀態存 `localStorage('ces_demo_mode')`，預設關閉。
- 開啟後：`document.body` 加 `demo-mode` class、`#demoBanner` 顯示橙色橫幅、`.demo-only` 元素顯示「示範」徽章。
- 需要標記「示範」的功能：學校 SQL 查詢（新增用戶／批次匯入）、重設密碼的示範驗證碼、家長通知（`notifyParents`，`sent:false`）。
- 不標記（真實功能）：停用／啟用、軟刪除、CSV 匯出、活動管理、報名與點名。
- 「原理說明」`#demoInfoModal`：逐條對照「示範做法／正式做法」。

### 15.7 部署

1. 重新貼上 `2-backend` 9 個 `.gs`（至少 `01_Code`／`02_Auth`／`07_Utils`／`10_Account`）。
2. 「管理部署」→ 新版本 → 部署。
3. `?action=health` 應回 `"1.10"`。
4. **不必**重跑 `setupDatabase()`：`Users` 表頭會自動補 `Status` 欄。
5. 前端更新 `1-frontend`（Pages 自動部署）。

- 測試：e2e 151 項（Chrome 與 Edge 各 151/151），其中 #133–151 為 v1.10 測試。

---

## 十六、v1.11 变更（家長名單改讀 Parents 工作表）

> 目的：v1.8 的 `notifyParents` 回傳的家長資料是程式內建的 5 筆合成資料；v1.11 改成**真的從 `Parents` 工作表讀取**，並在 mock 與 GAS 兩邊行為一致。

### 16.1 Parents 工作表（第 5 張表）

| 欄 | 欄名 | 型別 | 說明 |
| --- | --- | --- | --- |
| A | `StudentID` | 文字 | 學生學號（如 `S2201`） |
| B | `ParentName` | 文字 | 家長姓名 |
| C | `ParentEmail` | 文字 | 家長 Email（選填） |
| D | `ParentPhone` | 文字 | 家長電話（選填，回傳時遮罩） |

- 由 `setupDatabase()` 自動建立並寫入 5 筆示範資料（S2201–S2205）。
- 一個學生一位主要家長；同學生多筆時取**最後一筆**。

### 16.2 `notifyParents` 回應新增欄位

| 欄位 | 型別 | 說明 |
| --- | --- | --- |
| `source` | 文字 | `"Parents"`（工作表有資料）或 `"fallback"`（工作表為空，改用合成資料） |
| `parentsCount` | 數字 | 工作表家長筆數 |
| `note` | 文字 | 會註明「家長資料來源：Parents 工作表（N 筆）」或「合成資料（工作表為空）」 |

其餘欄位（`mode`、`channel`、`event`、`template`、`recipients`、`sql`、`log`、`sent`）不變；`recipients` 仍只含該活動**已確認報名**的學生，電話一律遮罩為 `****1234`。

### 16.3 `Parents` 為空時的行為

- 回 `source: "fallback"`、`parentsCount: 0`。
- 收件人仍會產生（家長名稱顯示「（未登記）」、Email／電話為空），避免通知流程中斷；前端提示「資料來源：合成資料（Parents 工作表為空）」。

### 16.4 前端顯示

`admin.js` 的通知預覽彈窗在「收件人（N 位家長）」右側顯示「資料來源：Parents 工作表（N 筆）」。

### 16.5 部署與測試

- GAS：重新部署 `01_Code.gs`、`07_Utils.gs`、`08_Notify.gs`，並**重跑 `setupDatabase()`**（會新增 `Parents` 工作表）；`?action=health` 應回 `"1.11"`。
- mock：`node 4-local-demo/server.js`，health 回 `1.11`；`__dbcheck` 會多一個 `parents` 欄位。
- 端到端測試：**155 / 155**（新增 4 項，見 07 報告 §2.12）。


---

## 十七、v1.12 变更（只加文件與 UI，不改 API）

> v1.12 **沒有任何 API 變更**：22 個 action、參數、回傳與錯誤碼全部與 v1.11 相同；mock server 版本仍為 `1.11`。

### 17.1 管理員「接口說明」分頁

- 位置：管理員後台 →「接口說明」（`1-frontend/admin.html` 的 `#tab-api`）。
- 內容：22 個 action 的用途／誰能呼叫／主要參數／回傳重點，資料來自 `1-frontend/assets/js/admin.js` 的 `API_SPECS` 常數。
- 權限：只給 `Admin` 看（`Teacher` 分頁以 `d-none` 隱藏，且不載入資料）。
- 目的：讓管理員不必翻文件就能回答「這個功能打哪個接口、要傳什麼、回什麼」。

### 17.2 新增交付文件

| 文件 | 內容 |
| --- | --- |
| `21_全量回归测试报告.md` | 本機環境 vs 測試環境、158 項回歸結果、功能覆蓋矩陣、重現步驟、已知限制 |
| `22_API接口手册.md` | 22 個接口的人話版（接受什麼、回傳格式、底層調用、資料怎麼用、錯誤碼） |
| `23_密码与加密方案说明.md` | 加鹽 SHA-256 的原理、與 MD5／PBKDF2／bcrypt／Argon2／SSO 的比較、量測數據與取捨 |

### 17.3 測試

- 端到端 **158 / 158**（Chrome 158.0.8127.108、Edge 158.0.4370.45）。
- 新增 #156–#158：管理員看得到分頁並列出 22 接口、表內容正確、老師看不到分頁。
- 回歸細節見 `21_全量回归测试报告.md`。


---

## 十八、v1.14 变更（未出席管理）

> v1.14 新增 3 個 action、Registrations 追加 3 欄、新增第 6 張表 `NotificationLog`，並把「未出席通知」納入每日觸發器。

### 18.1 `getAbsenceList`（GET）

| 參數 | 必填 | 說明 |
| --- | --- | --- |
| `userID` | ✅ | 呼叫者 |
| `eventID` | ❌ | 指定活動；不帶則回傳「可管理的已結束活動清單」 |

回傳 `data`：`{events:[{eventID,name,eventEnd,hostID,absentCount}], eventID, eventName, absentees:[{userID,name,class,grade,parentName,parentEmail,parentPhoneMasked,followUp,followUpNote,notifiedAt}], summary:{absent,pending,notified,leave,exempt}, log:[...], sql}`

權限：Teacher 只限自己負責的活動；Admin 全部。指定的活動若尚未結束 → `EVENT_NOT_ENDED`。

### 18.2 `notifyAbsentees`（POST）

| 參數 | 必填 | 說明 |
| --- | --- | --- |
| `userID` | ✅ | 呼叫者 |
| `eventID` | ✅ | 活動 |
| `channel` | ❌ | `email`／`sms`／`both`（預設 `both`） |
| `resend` | ❌ | `true` 時連「已通知」者再發一次 |

回傳：`{eventID, channel, notified:3, logCount:9, recipients:[...], summary:{...}}`。沒有可通知對象 → `NOTHING_TO_NOTIFY`。每次呼叫會把 FollowUp 由「待跟進」改「已通知」並更新 `NotifiedAt`、寫入 `NotificationLog`（示範模式 `Note=示範模式（未實際送出）`）。

### 18.3 `setAbsenceFollowUp`（POST）

參數 `userID`、`eventID`、`targetUserID`、`status`（`待跟進`／`已通知`／`請假`／`豁免`）、`note`（可空）。非白名單值 → `VALIDATION_ERROR`。

### 18.4 資料表變更

- Registrations 追加：**R 欄 `FollowUp`**、**S 欄 `FollowUpNote`**、**T 欄 `NotifiedAt`**（表頭由 `07_Utils.gs` 自動修復，舊列空白＝待跟進）。
- 新增第 6 張表 **`NotificationLog`**：`LogID／EventID／EventName／UserID／Recipient／Channel／Contact／Status／SentAt／Note`。

### 18.5 自動化

`06_Triggers.gs` 新增 `sendAbsenceNotifications()`（每日 08:00，由 `installDailyTrigger()` 一併安裝）：掃「EventEnd 在最近 24 小時內」且仍有待跟進未出席者的活動，自動發通知（排除已通知／請假／豁免）。

### 18.6 部署

重新部署全部 `.gs`（至少 `01_Code.gs`、`06_Triggers.gs`、`07_Utils.gs`、新增 `09_Absence.gs`），並重跑一次 `setupDatabase()` 以建立 `NotificationLog` 與補 Registrations 表頭；`?action=health` 應回 `"1.14"`。

---

## 十九、v1.15 变更（各级别参与统计，无新 action）

> v1.15 **没有新增 action**；`getDashboardStats` 回传多一个 `byGrade` 数组。mock server 版本 `1.15`，GAS `07_Utils.gs` 的 `VERSION = '1.15'`。

### 19.1 `getDashboardStats.data.byGrade`

固定回传 **S1–S6 六列**（即使某年级没有学生也保留，方便图表稳定）：

| 栏位 | 型别 | 说明 |
| --- | --- | --- |
| `grade` | string | `S1`…`S6` |
| `students` | number | 该年级学生人数（`role='Student'`） |
| `participants` | number | 该年级「至少有一笔 Confirmed 报名」的去重学生数 |
| `registrations` | number | 该年级所有 Confirmed 报名次数（人次） |
| `attended` | number | 该年级按「已开始活动」计算的出席人次 |
| `startedConfirmed` | number | 该年级在「已开始活动」中的 Confirmed 人次（出席率分母） |
| `participationRate` | number | `participants / students`（百分比取 1 位小数，`students=0` 时为 0） |
| `attendanceRate` | number | `attended / startedConfirmed`（已开始活动口径；分母 0 时为 0） |

口径与 `totals` 一致：只算 Active 活动、`markAttendance` 仍需活动已开始；被取消 / 软删除的报名不计。

### 19.2 统计页 UI

- 卡片「各級別參與與出席」：`#gradeFilter` 内 7 个 chip（全部年級 / S1–S6，单选，`aria-pressed`）＋ `#gradeSummary` 摘要 ＋ `#chartByGrade` 双数据集柱状图（參與率、出席率，y 轴 0–100%）＋ `#byGradeTableBody` 7 栏表格。
- 预设「全部年級」＝ 6 列全列；点某个年级只显示该列并更新摘要与图表；「全部年級」还原。
- 无资料时显示 `#byGradeEmpty`，不渲染空图表。

### 19.3 边界测试（v1.15 补测）

| 情境 | 期望 | 实际错误码/讯息 |
| --- | --- | --- |
| 报名截止早于报名开始 | 拒绝 | `VALIDATION_ERROR`「RegEnd 必須晚於 RegStart」 |
| 活动结束早于活动开始 | 拒绝 | `VALIDATION_ERROR`「EventEnd 必須晚於 EventStart」 |
| 活动开始早于报名截止 | 拒绝 | `VALIDATION_ERROR`「EventStart 必須晚於 RegEnd」 |
| 日期格式错误（13 月 45 日） | 拒绝 | `VALIDATION_ERROR`「RegStart 格式錯誤（需 YYYY-MM-DD HH:mm）」 |
| 重复报名 | 拒绝 | `ALREADY_REGISTERED`「已報名此活動」 |
| 名额已满 | 自动候补 | `success:true`、`status:'Waitlist'`、正取人数不变 |
| 活动名称含 HTML / Emoji | 建立成功、前端以文字显示 | 后端保留原文；前端 `escapeHtml` 后无 `<img>` 注入 |
| 登入帐号含 HTML | 拒绝（非 500） | `AUTH_FAILED`「帳號或密碼錯誤」 |

### 19.4 部署

- 后端：重新部署 `05_Stats.gs`（其餘 `.gs` 不改也可用），**不需要** `setupDatabase()`。
- `?action=health` 应回 `"version":"1.15"`。
- 前端：`stats.html`、`assets/js/admin.js`、`assets/css/style.css`，重新上传 / 等 GitHub Pages 部署后 Ctrl+F5。