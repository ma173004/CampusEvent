# API 接口手冊（給管理員與評審看的版本）

> 本文件把系統全部 **22 個 API** 用同一種格式寫清楚：**誰能呼叫、要傳什麼、回什麼格式、底層調用了什麼、資料最後被誰使用**。
> 更嚴謹的欄位級契約在 [`05_API契约与数据字典.md`](05_API契约与数据字典.md)；本手冊是「人話版」，可直接貼進報告或給老師看。
> 系統內也看得到：管理員後台 →「接口說明」分頁（會即時列出這 25 個接口）。

---

## 一、先講清楚：這裡的「接口」是什麼

```
瀏覽器（6 個頁面）
   │  assets/js/api.js：唯一出口，統一組 request
   │  GET  ?action=xxx&參數…        （讀取）
   │  POST body=JSON（text/plain）  （寫入，避免 CORS 預檢）
   ▼
Google Apps Script Web App（單一入口 doGet / doPost）
   │  01_Code.gs：action 分派 → 22 個函式之一
   ▼
7 個 .gs 模組 → Google 試算表 5 張工作表
```

- **統一網址**：`https://script.google.com/macros/s/<部署ID>/exec`
- **統一方法**：GET 查詢字串、POST body 為 JSON 字串（`Content-Type: text/plain`）
- **統一格式**：一律 HTTP 200，成敗看 body 的 `success`

```json
// 成功
{ "success": true, "data": { … } }

// 失敗
{ "success": false, "code": "NOT_ELIGIBLE", "message": "不符合報名資格：限 S5", "data": { } }
```

**錯誤碼一覽**（程式靠 `code` 判斷，訊息可直接顯示給使用者）

| 類別 | 錯誤碼 |
| --- | --- |
| 參數 | `INVALID_ACTION`、`INVALID_PARAM`、`VALIDATION_ERROR`、`NOT_FOUND`、`ALREADY_EXISTS` |
| 身分 | `AUTH_FAILED`、`NOT_AUTHORIZED`、`ACCOUNT_LOCKED`、`ACCOUNT_DISABLED`、`PRIVACY_NOT_ACCEPTED`、`ROLE_NOT_ALLOWED` |
| 業務 | `NOT_ELIGIBLE`、`ALREADY_REGISTERED`、`REG_CLOSED`、`EVENT_STARTED`、`CONFLICT`、`NOT_REGISTERED`、`MANDATORY_EVENT`、`EVENT_NOT_STARTED`、`ALREADY_DELETED`、`CODE_EXPIRED`、`TOO_MANY_ATTEMPTS` |
| 系統 | `SERVER_ERROR` |

---

## 二、25 個接口總表

| # | action | 做什麼 | 誰能呼叫 | 主要參數 | 回傳重點 |
| --- | --- | --- | --- | --- | --- |
| 1 | `health` | 健康檢查 | 公開 | — | `ok`、`time`、`version` |
| 2 | `login` | 登入 | 公開 | `userID`、`password`、`agreePrivacy` | 使用者資料（不含密碼）、`now` |
| 3 | `getEvents` | 活動列表 | 已登入 | `userID`、`sort` | `events[]`、`now` |
| 4 | `getEvent` | 單一活動詳情 | 已登入 | `userID`、`eventID` | `event`（含資格與我的狀態） |
| 5 | `getCalendarData` | 月曆資料 | 已登入 | `userID` | `events[]`、`holidays[]`、`now` |
| 6 | `registerEvent` | 報名／候補 | 學生 | `userID`、`eventID`、`confirm` | `status`、`promoted` |
| 7 | `cancelRegistration` | 取消報名 | 學生 | `userID`、`eventID` | `status`、`promoted` |
| 8 | `manageEvent` | 新增／修改／取消活動 | 老師、管理員 | `userID`、`action`、`payload` | `event`、`autoEnrolled` |
| 9 | `getParticipantList` | 名單＋候補 | 老師（本人活動）、管理員 | `userID`、`eventID` | `confirmed[]`、`waitlist[]` |
| 10 | `markAttendance` | 標記／取消出席 | 老師（本人活動）、管理員 | `userID`、`eventID`、`targetUserID`、`attended` | `confirmed[]` |
| 11 | `previewEligibility` | 資格人數試算 | 老師、管理員 | `userID`、`classes`、`grades`、`clubs`、`requireOfficer` | `count`、`rule`、`text` |
| 12 | `getDashboardStats` | 儀表板統計 | 老師、管理員 | `userID` | `totals`、`byClass`、`byGrade`、`byCategory`、`byEvent` |
| 13 | `exportReport` | 匯出 CSV | 老師（本人活動）、管理員 | `userID`、`type`、`eventID` | `filename`、`csv`、`rows` |
| 14 | `notifyParents` | 家長通知（示範） | 老師（本人活動）、管理員 | `userID`、`eventID`、`channel` | `recipients[]`、`sql`、`source` |
| 15 | `getUsers` | 使用者清單 | 管理員 | `userID` | `users[]` |
| 16 | `updateUserRole` | 改角色 | 管理員 | `userID`、`targetUserID`、`role` | `user` |
| 17 | `createUser` | 新增用戶（查學校資料） | 管理員 | `userID`、`studentNo`、`role`、`club` | `userID`、`defaultPassword`、`sql` |
| 18 | `requestPasswordReset` | 申請重設（寄驗證碼） | 本人或管理員 | `targetUserID`、`actorID` | `demoCode`、`email`、`expireMinutes` |
| 19 | `confirmPasswordReset` | 用驗證碼改密碼 | 本人或管理員 | `targetUserID`、`actorID`、`code`、`newPassword` | `ok`、`attemptsLeft` |
| 20 | `setUserStatus` | 停用／啟用 | 管理員 | `userID`、`targetUserID`、`status` | `userID`、`status` |
| 21 | `deleteUser` | 軟刪除帳號 | 管理員 | `userID`、`targetUserID` | `userID`、`deleted` |
| 22 | `importStudents` | 批次匯入新生 | 管理員 | `userID`、`source`、`text` | `created[]`、`skipped`、`errors` |

---

## 三、逐個接口：要傳什麼、回什麼、用在哪

### 1. `health` — 健康檢查

```http
GET /exec?action=health
```
```json
{ "success": true, "data": { "ok": true, "time": "2026-10-18 09:00", "version": "1.11" } }
```
- **底層**：無（只回常數與目前時間）。
- **資料運用**：部署後確認「新版本真的上線了」；前端不呼叫，是給人與測試用的。
- **驗收**：升級後 `version` 應等於 README 標示的版本。

### 2. `login` — 登入

| 項目 | 內容 |
| --- | --- |
| 方法 | POST（也接受 GET） |
| 參數 | `userID`（學號／工號，自動去空白轉大寫）、`password`（**不 trim**）、`agreePrivacy`（必須 `true`） |
| 回傳 | `data.user = {userID, name, role, email, class, club, grade, isOfficer, status}`、`data.now` |

```json
POST /exec
{ "action": "login", "userID": "s2201", "password": "student123", "agreePrivacy": true }
```
```json
{ "success": true, "data": {
  "user": { "userID": "S2201", "name": "王小明", "role": "Student", "class": "5A", "grade": "S5", "status": "Active" },
  "now": "2026-10-18 09:00" } }
```
- **底層**：`02_Auth.gs` → `readUsers_()` 取該列 → `verifyPassword_()`（SHA-256(鹽+":"+密碼) 與資料庫雜湊比對）→ 檢查 `Status`、檢查鎖定 → 成功清失敗計數。
- **資料運用**：登入成功後，前端把 `user` 存進 `localStorage.ces_user`，之後每個請求都帶 `userID` 當身分；後端每次再查一次 Users 驗角色（不信任前端）。
- **安全**：回應**永不包含** `password`／`passwordHash`／`salt`；失敗次數記在快取，5 次鎖 15 分鐘。

### 3. `getEvents` — 活動列表

| 項目 | 內容 |
| --- | --- |
| 參數 | `userID`、`sort`（`time`／`timeDesc`／`eligDesc`／`eligAsc`／`latest`，前端排序可不傳） |
| 回傳 | `data.events[]`（每個含時間、地點、名額統計、資格條件、`isMandatory`、`started`、`myStatus`）、`data.now` |

```json
GET /exec?action=getEvents&userID=S2201
```
```json
{ "success": true, "data": { "now": "2026-10-18 09:00", "events": [ {
  "eventID": "20261020a", "name": "旅行日介紹工作坊", "category": "學術", "location": "禮堂",
  "regStart": "2026-10-10 08:00", "regEnd": "2026-10-19 18:00",
  "eventStart": "2026-10-20 09:00", "eventEnd": "2026-10-20 12:00",
  "eligibleClasses": "ALL", "eligibleGrades": "ALL", "eligibleClubs": "ALL", "requireOfficer": false,
  "maxQuota": 60, "confirmedCount": 2, "waitlistCount": 0,
  "isMandatory": false, "started": false, "myStatus": "Confirmed", "eligible": true
} ] } }
```
- **底層**：`03_Events.gs` 讀 Events／Users／Registrations → `buildEventView_()` 計算名額、我的狀態、資格。
- **資料運用**：活動列表、月曆（`getCalendarData`）、後台活動表、統計頁都靠這份資料；`now` 是**前端唯一時間來源**（月曆初始月份、今日標籤都用它）。

### 4. `getEvent` — 活動詳情

- 參數：`userID`、`eventID`。回傳單一 `event`（欄位同上，另含 `description`、`hostName`）。
- **資料運用**：詳情頁顯示資格、名額、報名按鈕；老師／管理員看得到「參加性質」與負責老師。

### 5. `getCalendarData` — 月曆

```json
{ "success": true, "data": { "events": [ { "eventID": "20261019a", "name": "升旗禮", "start": "2026-10-19", "isMandatory": true, "isHost": false, "joined": true } ], "holidays": [ { "date": "2026-10-01", "name": "國慶日" } ], "now": "2026-10-18 09:00" } }
```
- **底層**：`03_Events.gs` `getCalendarData_()`，把 5 張表的資料濃縮成日曆事件。
- **資料運用**：主頁 FullCalendar 上色（紅日／我主持／已報名／必須參加）；`now` 讓月曆開在「伺服器認定的今天」。

### 6. `registerEvent` — 報名

| 項目 | 內容 |
| --- | --- |
| 參數 | `userID`、`eventID`、`confirm`（撞期時第二次帶 `true`） |
| 回傳 | `data.status`（`Confirmed` / `Waitlist`）、`data.promoted`（取消時遞補者） |

```json
{ "success": false, "code": "CONFLICT", "message": "與其他活動時間衝突",
  "data": { "conflicts": [ { "eventID": "20261020a", "name": "旅行日介紹工作坊", "eventStart": "2026-10-20 09:00", "eventEnd": "2026-10-20 12:00" } ] } }
```
- **底層**：`04_Registrations.gs` 八步順序：使用者存在 → **只限學生** → 活動存在 → 資格 → 重複 → 報名窗口 → 已開始 → 撞期（需 `confirm`）→ 名額（滿則候補）→ 寫入 RegTime。
- **資料運用**：寫入 `Registrations`；名額、候補、統計、點名名單全部由這張表推導；取消時會自動把最早候補遞補成正式並回報 `promoted`。

### 7. `cancelRegistration` — 取消報名

- 參數：`userID`、`eventID`。回傳 `{status:"Cancelled", promoted:{…}|null}`。
- **限制**：只限學生；**必須參加**的活動回 `MANDATORY_EVENT`；已開始回 `EVENT_STARTED`。

### 8. `manageEvent` — 活動增刪改（老師／管理員）

| 參數 | 內容 |
| --- | --- |
| `action` | `create`／`update`／`cancel` |
| `payload` | 名稱、類別、地點、四個時間、名額、三個資格白名單、`requireOfficer`、`isMandatory`、簡介、`hostID`（管理員可指定） |

```json
{ "success": true, "data": { "event": { "eventID": "20261210a", "name": "校園攝影工作坊" }, "autoEnrolled": 5 } }
```
- **底層**：`03_Events.gs` `manageEvent_()` → 白名單驗證 → 寫 Events（`cancel` 是軟刪除 `Status=Cancelled`）→ 若 `isMandatory` 則 `autoEnrollMandatory_()` 自動把合資格學生加入確認名單。
- **資料運用**：寫入 Events 與 Registrations；`autoEnrolled` 數字直接顯示在老師的儲存成功提示裡。

### 9. `getParticipantList` — 名單與候補

- 參數：`userID`、`eventID`。回傳 `confirmed[]`（含 `attended`）、`waitlist[]`（依 RegTime）。
- **權限**：老師只能看自己負責的活動，管理員可看全部。
- **資料運用**：點名頁的名單、匯出 CSV、家長通知的收件人來源。

### 10. `markAttendance` — 點名

- 參數：`userID`、`eventID`、`targetUserID`、`attended`（`true`/`false`）。
- **規則**：活動**未開始**回 `EVENT_NOT_STARTED`；只能標記 `Confirmed` 名單內的人。
- **資料運用**：更新 `Registrations.Attended`；統計頁的出席率、匯出報表的「出席狀態」都用它。

### 11. `previewEligibility` — 資格人數試算

- 參數：`userID`、`classes`、`grades`、`clubs`（逗號分隔，空＝不限）、`requireOfficer`。
- 回傳：`{count, students:≤20, rule, text}`。
- **資料運用**：老師在表單勾選資格時**即時看到「符合條件的學生：N 人」**；0 人會顯示紅色警告，避免建立「沒人能報名」的活動。

### 12. `getDashboardStats` — 統計

- 參數：`userID`（**只限老師／管理員**）。
- 回傳：`totals{events,activeEvents,startedEvents,pendingEvents,registrations,confirmed,attended,waitlist,attendanceRate,attendance{scope:'started',eventCount,eventNames,confirmed,attended,absent,rate}}`、`byClass[]`、`byGrade[]`、`byCategory[]`、`byEvent[]`。
- `byGrade[]`（v1.15）：`{grade, students, participants, registrations, attended, startedConfirmed, participationRate, attendanceRate}`；固定 S1–S6 六列，`participationRate = participants/students`、`attendanceRate = attended/startedConfirmed`（只計已開始活動）。
- **資料運用**：數據報表頁的 4 張統計卡、圓餅圖（只計已開始的活動）、各班／各級參與人次、明細表、年級篩選（v1.15，前端 `renderGradeSection` 以 `byGrade` 畫柱狀圖與表格）；口徑寫在 `07_测试报告与验收.md`。

### 13. `exportReport` — CSV 匯出

- 參數：`userID`、`type`（`participants`／`events`）、`eventID`（`participants` 必填）。
- 回傳：`{filename, mime:"text/csv", rows, bytes, csv, generatedAt}`。
- **資料運用**：前端收到後用 Blob 下載（加 UTF-8 BOM，Excel 不亂碼）；老師拿去做活動檢討，管理員拿去做全學期統計。

### 14. `notifyParents` — 家長通知（示範）

- 參數：`userID`、`eventID`、`channel`（`email`／`sms`／`both`）。
- 回傳：`{mode:"demo", channel, event, template{title,body}, recipients[], source, parentsCount, sql{statement,note}, log{statement}, sent:false, note}`。
- **底層**：`08_Notify.gs` → `readParents_()` 讀 **Parents 工作表** → 只留該活動已確認的學生 → 遮罩電話。
- **資料運用**：老師在後台預覽「會寄給誰、內容長怎樣、SQL 長怎樣」；**實際不發送**（示範模式），正式環境改成呼叫 eClass／SMS 閘道即可。

### 15–22. 使用者管理（全部只限管理員）

| action | 接受 | 回傳 | 資料運用 |
| --- | --- | --- | --- |
| `getUsers` | `userID` | 使用者清單（不含密碼） | 權限管理分頁 |
| `updateUserRole` | `targetUserID`、`role` | 更新後的使用者 | 改角色；不能改自己 |
| `createUser` | `studentNo`、`role`、`club` | 帳號、`defaultPassword`、`sql` | 依學校資料建帳號（`S+學號`、`pw+生日`） |
| `requestPasswordReset` | `targetUserID` | `demoCode`、遮罩 Email、10 分鐘、5 次 | 管理員幫學生重設時取得驗證碼（示範直接顯示） |
| `confirmPasswordReset` | `code`、`newPassword` | `ok`、`attemptsLeft` | 驗證碼正確才寫入新雜湊 |
| `setUserStatus` | `status`（`Active`/`Disabled`） | 使用者 | 停用後不能登入，資料保留 |
| `deleteUser` | `targetUserID` | `{deleted:true}` | 軟刪除（`Status=Deleted`），紀錄保留 |
| `importStudents` | `source`（`sql`/`csv`）、`text` | `created[]`、`skipped`、`errors` | 開學批次建帳號；初始密碼只顯示一次 |

---

### 23–25. 未出席管理（v1.14）

| # | action | 方法 | 誰能呼叫 | 用途 |
| --- | --- | --- | --- | --- |
| 23 | `getAbsenceList` | GET | 老師（本人活動）／管理員 | 列出已結束活動的未出席名單、統計、通知紀錄、等價 SQL |
| 24 | `notifyAbsentees` | POST | 老師（本人活動）／管理員 | 對未出席者發「學生 Email＋家長 Email／SMS」，寫 NotificationLog |
| 25 | `setAbsenceFollowUp` | POST | 老師（本人活動）／管理員 | 改跟進狀態：待跟進／已通知／請假／豁免＋備註 |

```js
// 23. 取得未出席清單
API.getAbsenceList('T002', '20260925a')
// → { success:true, data:{ absentees:[{userID:'S2203', parentName:'張先生', ...}], summary:{absent:3,pending:3,...}, log:[...] } }

// 24. 通知（示範模式不實際發送）
API.notifyAbsentees('T002', '20260925a', 'both', false)
// → data:{ notified:3, logCount:9, recipients:[...] }

// 25. 標記請假
API.setAbsenceFollowUp('T002', '20260925a', 'S2204', '請假', '家長已回覆：病假')
```

> 詳細流程、通知模板、SQL 與驗收步驟見 `26_未出席管理.md`。

## 四、資料怎麼被使用（誰看得到什麼）

| 資料 | 產生者 | 使用者 | 用途 |
| --- | --- | --- | --- |
| Users（帳號、角色、班別） | 學校資料／管理員匯入 | 本人、老師（只看名單）、管理員 | 登入、資格判斷、名單顯示 |
| Events（活動） | 老師／管理員 | 全校 | 日曆、列表、詳情 |
| Registrations（報名） | 學生（報名）、系統（自動報名） | 學生本人、負責老師、管理員 | 名額、候補、點名、統計 |
| Holidays（紅日） | 管理員 | 全校 | 日曆紅日 |
| Parents（家長） | 學校資料／管理員 | 負責老師、管理員（只顯示遮罩） | 家長通知示範 |

- **學生**只看得到自己的報名狀態與公開活動資料。
- **老師**只看得到「自己負責」活動的完整名單；其他活動只有公開資訊。
- **管理員**看全部，但**密碼永遠看不到**（只有不可逆雜湊），只能重設。
- 所有資料都在 Google 試算表（學校 Google 帳戶持有），前端只拿得到經過權限過濾的 JSON。

---

## 五、怎麼自己驗證（管理員 3 分鐘）

1. 管理員登入 → 後台「**接口說明**」分頁：核對 22 個接口的權限與參數。
2. 打開 `…/exec?action=health`，確認 `version` 與 README 一致。
3. 用錯的密碼登入 5 次 → 第 6 次（即使密碼正確）應顯示「登入失敗次數過多」。
4. 學生帳號打開任一活動 → 應看不到「匯出 CSV／通知家長」按鈕（那是老師功能）。
5. 管理員 → 匯出 CSV → 打開檔案應為 UTF-8、中文不亂碼。

> 完整自動化驗證：`3-docs/07_测试报告与验收.md`（171 / 171，Chrome 與 Edge 各一次）、`21_全量回归测试报告.md`（環境與重現方式）。
