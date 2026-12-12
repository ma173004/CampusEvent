## v1.15.1（最新）

- **修正線上 bug**：後台「未出席管理」→「匯出 CSV」出現 `downloadCsv is not defined`。原因是 `downloadCsv()` 定義在 `initAdmin()` 內，未出席區塊呼叫不到；已提升到 IIFE 最外層並刪除重複定義（只改前端 `admin.js`，後端與 mock 不用動）。
- 依照「所有內部功能都要能用」的要求，補 **7 項按鈕回歸**：報名名單匯出 CSV、未出席名單載入、未出席匯出 CSV、未出席通知、跟進狀態更新、接口說明分頁、整段操作無 JS 例外。
- 回歸測試 190 → **197 / 197**（Chrome 與 Edge 皆通過）；截圖 49 → **51 張**。

## v1.15

- 統計頁新增「各級別參與與出席」：`byGrade`（S1–S6）、年級篩選 chips、參與率／出席率柱狀圖與 7 欄表格。
- 首次為四個邊界補測試：重複報名（`ALREADY_REGISTERED`）、活動額滿（自動候補）、錯誤日期（4 種 `VALIDATION_ERROR`）、特殊字元（後端保留原文、前端跳脫）。
- 回歸測試 171 → **190 / 190**（Chrome 與 Edge 皆通過）；截圖 47 → **49 張**。
- 後端只改 `05_Stats.gs`（新增 `byGrade`），前端改 `stats.html`／`admin.js`／`style.css`；版本 `1.15`。

# 版本紀錄 CHANGELOG

> 校園活動管理系統 · 馬君霖 ICT SBA
> 這份檔案記錄「每個版本改了什麼、由哪個提交負責、當時測試幾項」。
> 想快速看懂專案，請先讀 [`README.md`](README.md) 與 [`3-docs/09_系统架构说明.md`](3-docs/09_系统架构说明.md)。

---

## 一眼看懂：版本總覽

| 版本 | 主題 | 測試 | 對應提交 |
| --- | --- | --- | --- |
| v1.15 | 2026-12-12 | 各級別參與統計（年級篩選）、四類邊界測試 |
| **v1.0** | 從零建站：6 頁前端 + GAS 後端 + 4 張工作表 + 本機示範伺服器 | 26 / 26 | `9df7a23` `7e89e28` `7b6e584` `223405e` `055b537` |
| **v1.1** | 淡藍主題、必須參加活動、資格白名單點選、點名時序、統計口徑 | 45 / 45 | `acf0b34` `29adf3b` |
| **v1.2** | 報名只限學生、資格人數即時預覽、活動表單可滾動、圓餅圖只計已開始活動 | 65 / 65 | `49b77a6` `997119a` |
| **v1.2.1** | 老師視角統計／活動列表、手機後台免橫向滑動、詳情頁資格文案 | — | `1c16fa0` |
| **v1.3** | 署名與全站浮水印、手機月曆活動名稱走馬燈、GitHub 教學文件 | — | `9a94879` |
| **v1.4** | 修正彈窗灰屏（z-index）、報名成功改全寬橫幅、時間以後端為準 | 76 / 76 | `d4bcc4c` `2df4174` |
| **v1.5** | 活動列表多維篩選與雙向排序、點名頁活動篩選與狀態標識 | 91 / 91 | `3bc73f3` `8042c94` |
| **v1.6** | 密碼改「加鹽 SHA-256 雜湊」、登入自動升級、學校 SQL 適配方案 | 94 / 94 | `c4b16fc` |
| **v1.7** | 隱私政策同意、登入失敗鎖定、逾時登出、帳號正規化 | 104 / 104 | `b42950b` `4aa0bff` |
| **v1.8** | CSV 匯出、家長通知示範接口、無障礙、動態招呼語、統計 API 補權限 | 119 / 119（Chrome＋Edge） | `a26f0da` `076e8e3` |
| **v1.9** | 新增用戶（學校 SQL 比對）、Email 驗證碼重設密碼、隱私條款更新、eClass 限制說明 | 132 / 132（Chrome＋Edge） | `0f647fe` |
| **v1.10** | 停用／啟用帳號、軟刪除、批次匯入新生、管理員演示模式、瀏覽器判定標準 | **151 / 151**（Chrome＋Edge） | 已提交 |
| **v1.11** | 家長名單改讀 Parents 工作表、系統架構圖 | — | 已提交 |
| **v1.12** | 管理員「接口說明」分頁、全量回歸報告、API 手冊、密碼方案 | 158 / 158 | 已提交 |
| **v1.13** | 我的資料頁、全站資料集匯出、完整加密清單、表結構版本 | 158 / 158 | 已提交 |
| **v1.14** | 未出席管理、雙重通知、NotificationLog、每日自動通知 | **171 / 171**（Chrome＋Edge） | 本次提交 |

> 另有 12 個「GitHub 網頁介面」提交（`709c3ad`…`1409dca`），是在瀏覽器上直接改的：新增 `index.html` 自動跳轉、更新 GAS 網址、FullCalendar 中文化、移除登入頁測試帳號提示。

---

## v1.14（最新）— 未出席管理

### 改了什麼

| 檔案 | 改動 |
| --- | --- |
| `2-backend/09_Absence.gs` | **新檔**：未出席名單、通知、跟進狀態、自動通知 |
| `2-backend/07_Utils.gs` | Registrations 追加 3 欄、新增 `NotificationLog` 表、版本 → `1.14` |
| `2-backend/01_Code.gs` | 新增 3 個 action 分派 |
| `2-backend/06_Triggers.gs` | 每日 08:00 同時執行 `sendAbsenceNotifications()` |
| `4-local-demo/server.js` | 同一套 API 與通知紀錄（示範模式不實際發送） |
| `1-frontend/admin.html`／`admin.js`／`api.js` | 後台「未出席管理」分頁：統計卡、名單、通知、跟進、匯出、通知紀錄 |
| `3-docs/26_未出席管理.md` | 新增：流程、定義、資料表、通知模板、SQL、驗收 |

### 怎麼驗收

1. 老師 `T002/teacher123` → 後台「未出席管理」→ 選中秋活動 → 見 3 位未出席。
2. 按「通知未出席者」→ 橫幅 3 位、通知紀錄 9 筆（學生 Email＋家長 Email／SMS）。
3. 一位改「請假」→ 再通知 → 只發剩下 2 位。
4. 匯出 CSV → Excel 中文不亂碼。

### 測試

- 端到端：**171 / 171**（Chrome 158.0.8127.108、Edge 158.0.4370.45）。
- API／UI 專項：17/17、11/11。
- 部署：重新部署 `.gs`（含 `09_Absence.gs`）→ 重跑 `setupDatabase()` → `health` 回 `1.14`。

---

## v1.12 — 接口說明頁與交付文件

### 改了什麼

| 檔案 | 改動 |
| --- | --- |
| `1-frontend/admin.html` | 新增「接口說明」分頁（只有管理員看得到） |
| `1-frontend/assets/js/admin.js` | 內建 22 個 API 的規格表並渲染；非管理員隱藏分頁 |
| `3-docs/21_全量回归测试报告.md` | 新增：本機 vs 測試環境、158 項回歸結果、功能覆蓋矩陣 |
| `3-docs/22_API接口手册.md` | 新增：22 個接口的人話版說明 |
| `3-docs/23_密码与加密方案说明.md` | 新增：加鹽 SHA-256 與其他方案的比較、取捨、升級路徑 |

### 測試

- 端到端 **158 / 158**（Chrome 158.0.8127.108、Edge 158.0.4370.45 各一次）
- 另跑 GAS 離線：雜湊 17 / 17、邊界 14 / 14；`node --check` 全部通過

### 部署

- 只改前端：更新 `1-frontend`（admin.html／admin.js）後 **Ctrl+F5** 即可；後端與 mock server 不需改（health 仍 `1.11`）。

---
## v1.11— 家長名單改成真的讀 Parents 工作表

### 改了什麼

| 檔案 | 改動 |
| --- | --- |
| `2-backend/07_Utils.gs` | 新增 `Parents` 工作表（表頭與 5 筆示範資料）、`seedParents_()`、`setupDatabase()` 一併建立；版本 `1.11` |
| `2-backend/08_Notify.gs` | 改讀 `Parents` 工作表；回應新增 `source`／`parentsCount`、`note` 註明資料來源 |
| `4-local-demo/server.js` | 同步（`seedParents()`／`readParentsMap()`／`DATA.parents`／`__dbcheck.parents`），版本 `1.11` |
| `1-frontend/assets/js/admin.js` | 通知預覽彈窗顯示「資料來源：Parents 工作表（N 筆）」 |

### 測試

- 端到端 **155 / 155**（Chrome 158 與 Edge 158 各跑一次），新增 4 項（見 07 報告 §2.12）。
- 另新增 `3-docs/screenshots/44-error-classification.png`（錯誤分類統計圖），並嵌入 `3-docs/18_错误分类与案例分析.md`。

### 部署

1. GAS：重跑 `setupDatabase()`（新增 `Parents` 表）→ 重新部署 `01_Code.gs`／`07_Utils.gs`／`08_Notify.gs` → health 應回 `"1.11"`。
2. 前端：更新 `1-frontend`（`admin.js`）。
3. 本機示範：`node 4-local-demo/server.js` 即可。

---
## v1.10— 使用者管理補齊與演示模式

**功能**

- **停用／啟用帳號**（權限管理 → 帳號列「停用」／「啟用」）：停用後無法登入（`ACCOUNT_DISABLED`），但報名與出席紀錄保留；不能停用自己、不能停用最後一位管理員。
- **軟刪除帳號**（「刪除」）：`Status='Deleted'`，名單隱藏、登入被拒（訊息與停用不同），資料仍保留供統計與稽核；老師若仍有啟用中的活動會被擋下，需先改派負責老師。
- **批次匯入新生**（「批次匯入」）：來源可選 **學校 SQL 批次** 或 **CSV 貼上**，每行一個學生編號（可加角色），上限 50 筆；回傳新增／略過／錯誤三份清單，初始密碼沿用 `pw+生日` 並只顯示一次。
- **管理員演示模式**（左上開關）：開啟後出現橙色「示範模式」橫幅，並在「學校 SQL 查詢」「示範驗證碼」「家長通知」等模擬功能旁標記**示範**；「原理說明」彈窗逐條對照示範做法與正式做法。停用／刪除／匯出等**真實功能不標記**。
- **新增文件** `3-docs/20_浏览器测试判定标准.md`：Chrome 158／Edge 158 的執行方式、PASS/FAIL 定義、失敗記錄格式，可直接貼進報告附錄。

**檔案**

- 新增 `2-backend/10_Account.gs` 的 v1.10 段（`setUserStatus_`／`deleteUser_`／`importStudents_`、`countActiveAdmins_`）
- `2-backend/07_Utils.gs`：`VERSION '1.10'`、Users 表頭第 12 欄 `Status`、`readUsers_`／`userRow_`／`userPublic_`／`seedUserRow_` 加狀態
- `2-backend/02_Auth.gs`：登入檢查 `ACCOUNT_DISABLED`／已刪除訊息
- `2-backend/01_Code.gs`：新增 3 個 action 分派
- `4-local-demo/server.js`：同步 3 個 action 與狀態、`VERSION '1.10'`
- `1-frontend/admin.html`／`assets/js/admin.js`／`assets/js/api.js`／`assets/css/style.css`：狀態欄、停用/啟用/刪除按鈕、批次匯入彈窗、演示模式開關＋橫幅＋徽章＋原理說明彈窗
- 文件：`01`／`03`／`04`／`05`（第 15 節）／`07`（146 項、§2.11、截圖 40–43）／`14`（22 個 action）／`20` 新增
- 截圖：`40-admin-users-status`／`41-admin-import-students`／`42-demo-mode`／`43-demo-info`

**測試**

- 端到端 **151 / 151**（Chrome 158.0.8127.88、Edge 158.0.4370.45 各跑一次，headless CDP）
- 其中 §2.11 v1.10 共 19 項：批次匯入、初始密碼格式與登入、停用/啟用/刪除、最後一位管理員保護、演示模式開關與 5 個「示範」標記、原理說明彈窗、使用者表 9 欄

**部署**

1. 把 `2-backend` 的 9 個 `.gs` 重新貼上（至少要 `01_Code`／`02_Auth`／`07_Utils`／`10_Account`）。
2. GAS 編輯器 →「部署」→「管理部署」→ 編輯 → 版本選「新版本」→ 部署。
3. 開 `?action=health` 確認回 `"1.10"`。
4. **不必**重跑 `setupDatabase()`：`Users` 表頭會自動補上 `Status` 欄，舊資料視為 Active。
5. 前端只需更新 `1-frontend`（Pages 會自動部署）。

---

## v1.9 — 帳號管理：新增用戶與重設密碼

**功能**

- **新增用戶**（管理員 → 權限管理 → 「＋新增用戶」）：輸入學生編號（2206 或 S2206）→ 後端以「學校資料庫」查詢姓名／班別／年級／Email（示範用 3 筆假資料）→ 建立帳號 **S+學號**、初始密碼 **pw+生日**（例 `pw20100314`，**只顯示一次**）。畫面同時顯示遮罩 Email 與等價 SQL。
- **重設密碼（雙重驗證）**：使用者列按「重設密碼」→ 系統寄出 **6 位 Email 驗證碼**（10 分鐘內有效、最多錯 5 次）→ 輸入驗證碼與新密碼才算完成。畫面顯示遮罩 Email、示範驗證碼與等價 SQL。
- **隱私條款更新**：新增「資料向學校資料庫查詢」「生日只用來推導初始密碼、不儲存」「驗證碼只以雜湊存在快取」三條（`privacy.html` 與 `13_隐私政策.md` 同步）。
- **eClass 限制誠實記錄**：`19_家校通知接口设计.md` 新增「我們這份專案做不到 eClass 的原因」（6 個因素＋4 點取捨）。

**檔案**

- 新增 `2-backend/10_Account.gs`（createUser／requestPasswordReset／confirmPasswordReset、學校 SQL 假調用）
- 修改 `01_Code.gs`（3 個 action）、`07_Utils.gs`（VERSION 1.9）、`4-local-demo/server.js`（同步＋`__reset` 清驗證碼）
- 前端 `admin.html`（兩個 modal、使用者表第 8 欄）、`assets/js/admin.js`、`assets/js/api.js`、`privacy.html`

**測試**：Chrome 158 與 Edge 158 各 **132 / 132**（新增 13 項 v1.9）；截圖 38／39。

**部署**：貼 9 個 `.gs` → 重新部署 → `?action=health` 回 `"1.9"`；不必重跑 `setupDatabase()`（`Users` 表結構沒變）。

---

## v1.8 — 匯出、家校通知、無障礙

**功能**
- 登入頁新增「我已閱讀並同意《隱私政策》」勾選框；**未勾選不可登入**（前端不送請求、後端回 `PRIVACY_NOT_ACCEPTED`）
- 新增 `1-frontend/privacy.html`：收集哪些資料／用途／保存期限／安全措施／你的權利
- **連續 5 次登入失敗鎖定 15 分鐘**（GAS 用 `CacheService`、mock 用 `Map`）；鎖定期間即使密碼正確也拒絕
- **30 分鐘無操作自動登出**：`CES_AUTH.isIdleExpired()` → 跳 `login.html?expired=1&next=…` 並顯示提示
- **帳號正規化**：UserID 去前後空白、不分大小寫；密碼**不** trim（前導空格視為密碼一部分）
- 登入失敗會回 `attempts`（第 N 次失敗），達門檻回 `locked`／`remainMinutes`

**檔案**
- `2-backend/07_Utils.gs`（`VERSION 1.7`、`getUser_` 正規化、`LOGIN_MAX_FAIL`／`LOGIN_LOCK_MINUTES`／`getLoginLock_`／`registerLoginFailure_`／`clearLoginFailures_`）
- `2-backend/02_Auth.gs`（`login_` 改寫：隱私檢查 → 鎖定檢查 → 驗證 → 計次／清零）
- `4-local-demo/server.js`（同邏輯、`__unlock`、`VERSION 1.7`）
- `1-frontend/login.html`（勾選框、逾時提示、錯誤碼處理）、`1-frontend/privacy.html`（新增）、`assets/js/auth.js`（`touch`／`isIdleExpired`／`requireLogin`）、`assets/js/api.js`（`agreePrivacy`、成功後 `touch()`）
- `3-docs/05_API契约与数据字典.md`（第十二節）、`3-docs/07_测试报告与验收.md`（§2.8）、新增 `3-docs/13_隐私政策.md`

**部署**
- 需要重新部署 GAS（`02_Auth.gs`、`07_Utils.gs`）；`Users` 表結構未變，不必重跑 `setupDatabase()`
- `?action=health` 應回 `"1.7"`
- 前端更新 `login.html`、`privacy.html`、`auth.js`、`api.js`

**測試**：104 / 104 全部通過（新增 10 項）；另附**邊界與異常輸入離線測試 14 / 14**（空白 9 變體、特殊字元、Unicode、注入字串、長度 1–4096、型別異常、雪崩效應）

---

## v1.6 — 密碼安全

**功能**
- `Users` 表新增 `PasswordHash`（64 字 hex）與 `Salt`（32 字 hex），`Password` 欄保留但清空
- 密碼公式：`SHA-256( Salt + ":" + password )`（不可逆、每使用者獨立鹽）
- 登入改用雜湊比對；舊明文資料登入成功後**自動升級**，使用者無感
- `migratePasswords()` 一次性遷移腳本（可重複執行）
- 任何 API 都不再回傳 `Password` / `PasswordHash` / `Salt`；管理員只能重設、不能查看
- mock server 同步（Node `crypto`）＋新增 `?action=__dbcheck` 測試輔助

**檔案**
- `2-backend/07_Utils.gs`（函式 `generateSalt_` / `hashPassword_` / `constantTimeEquals_` / `verifyPassword_` / `migratePasswords`、表頭、種子）
- `2-backend/02_Auth.gs`（`login_` 改雜湊比對與自動升級）
- `4-local-demo/server.js`（同邏輯 + `__dbcheck`）
- `3-docs/01_数据库结构说明.md`、`3-docs/05_API契约与数据字典.md`（第十一節）、`3-docs/07_测试报告与验收.md`（§2.7）
- 新增 `3-docs/12_学校SQL适配方案.md`

**部署**
- 需要重新部署 GAS：先執行 `migratePasswords()`（或 `setupDatabase()` 補表頭），再部署新版本
- `?action=health` 應回 `"1.6"`

**測試**：94 / 94 全部通過（新增 3 項：錯誤密碼不可登入、正確密碼登入且回應無密碼欄位、資料庫查不到明文）

---

## v1.5 — 活動篩選

**功能**
- 活動列表：類別、地點、活動日期（起／迄）四種篩選＋「清除篩選」
- 排序新增：時間（遠→近）、資格（大範圍→小範圍）、資格（小範圍→大範圍）
- 資格「範圍大小」＝覆蓋率近似：班級 n/24、年級 n/6、學會 n/10、僅幹事 ×0.25（同欄 OR、跨欄 AND）
- 點名頁：活動選擇器可依關鍵字（名稱／編號／地點／類別）與狀態（全部／進行中／未進行／已結束）篩選
- 活動選單以 `<optgroup>` 分組、選項加 `【進行中】/【未進行】/【已結束】` 前綴，旁邊有狀態徽章
- 「已結束」的活動仍可點名（補登出席）

**檔案**
- `1-frontend/events.html`、`1-frontend/assets/js/event.js`
- `1-frontend/admin.html`、`1-frontend/assets/js/admin.js`
- `1-frontend/assets/css/style.css`（第 17 節）
- `3-docs/05_API契约与数据字典.md`（第十節）

**注意**：純前端改動，**GAS 不需要重新部署**。

---

## v1.4 — 灰屏修正與報名橫幅

**修正**
- 「新增活動」彈窗整片灰色、點不到：v1.3 把 `.modal` 與 `.modal-backdrop` 都設成 `z-index:1050`，backdrop 又插在 modal 之後 → 蓋住彈窗。改為 navbar 1030 / banner 1045 / backdrop 1050 / modal 1055 / toast 1090。
- 報名成功提示從右上角小 toast 改為**導覽列下方的全寬橫幅**（`CES_UI.banner()`，5.2 秒自動消失、可手動關閉、附「查看我的活動」連結，手機滿版）。
- 月曆「今天」與初始月份改用 **後端回傳的 `now`**（`getCalendarData` 多回傳 `now`），避免瀏覽器時鐘與伺服器不一致。
- 本機示範伺服器支援 `CES_NOW` 固定時間，測試才穩定。

**檔案**：`assets/css/style.css`、`assets/js/auth.js`、`assets/js/calendar.js`、`assets/js/event.js`、`2-backend/03_Events.gs`、`4-local-demo/server.js`、`3-docs/09_系统架构说明.md`、`3-docs/10_系统架构图.html`

**注意**：v1.4 有改後端 → GAS 要**重新部署**（但不用重跑 `setupDatabase()`）。

---

## v1.0 → v1.3 摘要

- **v1.0**：`login/dashboard/events/event_detail/admin/stats` 六頁；`api.js` 統一封裝、`auth.js` 登入與導覽；GAS `doGet/doPost` 單入口 + 7 個 `.gs`；4 張工作表（Users / Events / Registrations / Holidays）；本機 `4-local-demo/server.js` 用同一份契約；GitHub Actions 部署 Pages。
- **v1.1**：淡藍主題（參考麗澤中學官網配色）；`Events` 第 R 欄 `IsMandatory` 與自動報名；資格改白名單點選（班級 24／年級 6／學會 10）；點名鎖到活動開始；出席率只計已開始活動。
- **v1.2**：報名／取消只限學生（`ROLE_NOT_ALLOWED`）；新增 `previewEligibility` 即時顯示「符合條件的學生 N 人」；活動表單可滾動；圓餅圖改用 `totals.attendance`。
- **v1.2.1**：老師看得到統計與活動列表；手機後台免橫向滑動。
- **v1.3**：全站浮水印與署名、手機月曆活動名稱走馬燈。

---

## 怎麼對比「這次改了什麼」

### 方法 1：VSCode（最直覺，推薦給你）

1. `Ctrl + Shift + G` 開 **Source Control**
2. 點任何一個有改動的檔案 → 右邊會出現 **左右並排的紅綠 diff**
3. 想看歷史：檔案上按右鍵 → **Open Timeline**（或檔案總管下方 TIMELINE），可看到每一次改了什麼
4. 想比對任兩個提交：命令面板（`Ctrl+Shift+P`）→ `Git: Compare...`（需要 GitLens 擴充，可選）

### 方法 2：GitHub 網頁

- 單次提交：`Commits` → 點提交（紅＝刪除、綠＝新增）
- 兩個版本之間：`https://github.com/ma173004/CampusEvent/compare/<舊提交>...<新提交>`
  例：`compare/9a94879...main` = v1.3 到最新
- 某個檔案的历史：`Code` → 點檔案 → 右上 **History**

### 方法 3：GitHub Desktop

`History` 分頁 → 左邊點提交 → 右邊看該次所有檔案的紅綠差異。

### 方法 4：命令列（想學 Git 的話）

```powershell
git log --oneline --graph -15            # 提交圖
git show <提交>                          # 某次提交的完整改動
git show <提交> --stat                   # 只看改了哪些檔、幾行
git diff <舊提交> <新提交> -- <路徑>      # 只比某個檔案
git diff origin/main..main               # 本機比雲端多了什麼
git diff --stat origin/main..main        # 上面那行只看統計
```

### 建議先做：把版本打上標籤（Tag）

打了 Tag 之後，比對就變成 `v1.3...v1.5.0`，不用記 SHA：

```powershell
git tag v1.3 9a94879        # 舊版本補標籤
git tag v1.5.0              # 目前 HEAD
git push origin --tags      # 把標籤推上 GitHub
```

之後在 GitHub 的 `Compare` 頁面可以直接選 `v1.3` 和 `v1.5.0`。

---

## 檔案地圖（搞不清楚哪個檔在做什麼時看這裡）

| 路徑 | 職責 |
| --- | --- |
| `1-frontend/*.html` | 六個頁面（含 `index.html` 自動跳轉到登入頁） |
| `1-frontend/assets/js/api.js` | **唯一**呼叫後端的地方（改 GAS 網址只改這裡） |
| `1-frontend/assets/js/auth.js` | 登入狀態、導覽列、toast、**橫幅 banner**、確認框 |
| `1-frontend/assets/js/calendar.js` | 儀表板月曆（紅日／我主持／已報名／必須參加） |
| `1-frontend/assets/js/event.js` | 活動列表（四 Tab＋多維篩選＋排序）、報名／取消、詳情頁 |
| `1-frontend/assets/js/admin.js` | 後台：活動增刪改、資格預覽、點名、統計圖表 |
| `1-frontend/assets/css/style.css` | 全站樣式（主題色、卡片、日曆、橫幅、響應式） |
| `2-backend/01_Code.gs` | GAS 入口：`doGet/doPost` → action 分派 |
| `2-backend/02_Auth.gs` … `07_Utils.gs` | 權限、活動、報名、統計、觸發器、工具與資料表初始化 |
| `4-local-demo/server.js` | 本機示範後端（同一份 API 契約、記憶體種子資料） |
| `3-docs/*` | 資料庫說明、API 契約、測試報告、架構說明／架構圖、GitHub 教學 |
| `.github/workflows/deploy-pages.yml` | push 到 `main` → 自動把 `1-frontend` 部署到 Pages |
