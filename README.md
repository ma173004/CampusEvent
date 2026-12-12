# 校園活動管理系統 · Campus Event Management System

> 香港中學（例子） ICT SBA 專題研習 —— **馬君霖** 的作品，以「校園活動報名與管理」為題的完整網站系統。
> 全站頁面與截圖均帶有 `馬君霖 · ICT SBA` 浮水印，導覽列與頁面標題亦有署名。
> 前端為純靜態網頁（Bootstrap 5 + 原生 JavaScript），後端為 Google Apps Script，資料儲存於 Google 試算表。

---

## 一、這個系統可以做甚麼？

| 角色 | 可以做甚麼 |
| --- | --- |
| **學生 Student** | 用日曆／列表瀏覽活動 → 查看詳情（時間有否撞期、名額是否已滿、自己是否符合資格）→ 報名（滿額自動進入候補）→ 取消報名 → 查看「已參加／未參加」（必須參加的活動會自動報名，不可取消） |
| **老師 Teacher** | 新增／修改／取消自己負責的活動（資格用點選式多選：班級／年級／學會，填寫時即時顯示「符合條件的學生 N 人」）→ 設定「必須參加」讓合資格學生自動報名 → 查看報名名單 → 活動開始後標記出席 → 收到每日活動提醒電郵。**老師／管理員不參與學生報名**（介面不顯示報名按鈕，後端亦會擋） |
| **管理員 Admin** | 擁有老師全部權限，另可查看數據報表、管理所有用戶的角色（Student / Teacher / Admin） |

主要功能：未出席管理（活動後名單、雙重通知、請假豁免、匯出）、活動分類、活動日曆（公眾假期紅日、我主持／已報名／必須參加分色，手機可橫向滾動）、撞期警告（只警告不攔截）、候補名單自動遞補、名額控制、資格限制（班級／年級／學會／職位，**白名單點選**）、**必須參加活動（自動報名＋不能取消）**、點名時序限制（活動開始後才可點名）、權限控制（報名只限學生）、老師專屬主頁統計（我負責的活動／已開始／報名中）、手機版後台活動清單免橫向滑動、手機版月曆活動名稱走馬燈、全站浮水印與作者署名、資格人數即時預覽（同一欄 OR、不同欄 AND）、數據統計圖表（出席率與出席圓餅圖只計已開始活動）、每日郵件提醒。

**v1.15（最新）**：數據報表新增「**各級別參與與出席**」——年級篩選（全部年級／S1–S6）、參與率＋出席率柱狀圖與 7 欄表格；並補齊「**重複報名／活動額滿／錯誤日期／特殊字元**」四類邊界測試。回歸 **197 / 197**（Chrome＋Edge）。

**v1.14**：新增「**未出席管理**」——活動結束後自動列出「報了名但沒到」的學生，一鍵以「學生 Email＋家長 Email／SMS」雙重通知（示範模式不實際發送，只寫通知紀錄），可標記請假／豁免、匯出 CSV、查看 `NotificationLog`；`06_Triggers.gs` 支援每日 08:00 自動通知。新增第 6 張表 `NotificationLog`、Registrations 追加 3 欄。v1.14 需重新部署 GAS（`health` 應回 `1.14`），並重跑一次 `setupDatabase()`。

**v1.12**：管理員後台新增「**接口說明**」分頁，直接列出 25 個 API 的用途／誰能呼叫／主要參數／回傳重點（完整版見 `3-docs/22_API接口手册.md`）。

**v1.11**：`notifyParents` 的家長名單**真的讀 `Parents` 工作表**（第 5 張表，`setupDatabase()` 會自動建立並寫入 5 筆示範家長），通知彈窗標示「資料來源：Parents 工作表（N 筆）」；`Parents` 為空時自動退回合成資料並標示 `fallback`。

**v1.10**：使用者管理補齊——管理員可**停用／啟用**、**軟刪除**帳號（停用或刪除後無法登入，但報名與出席紀錄保留），並可**批次匯入新生**（來源：學校 SQL 批次或 CSV 貼上，上限 50 筆，回傳新增／略過／錯誤清單）；另加**管理員演示模式**開關（開啟後標記哪些是模擬功能，並用「原理說明」彈窗對照正式做法）。v1.10 需重新部署 GAS（`health` 應回 `1.10`），不必重跑 `setupDatabase()`。

**v1.9**：新增**帳號管理**——管理員可在「權限管理」按「＋新增用戶」，以學生編號呼叫學校 SQL 取得姓名／班別／Email，建立帳號 `S+學號`、初始密碼 `pw+生日`（只顯示一次）；亦可「重設密碼」，以 **Email 驗證碼雙重驗證**（6 位、10 分鐘、最多錯 5 次）確認是本人，畫面顯示遮罩 Email 與等價 SQL。v1.9 需重新部署 GAS（`health` 應回 `1.9`），不必重跑 `setupDatabase()`。

**v1.8**：新增**匯出 CSV**（出席名單／活動統計，Excel 不亂碼）、**家長通知示範接口**（預覽訊息、遮罩電話、等價 SQL，不實際發送）、**無障礙**（跳至主要內容、`aria-current`、可見焦點、尊重減少動態）、**依時間變化的招呼語**（早安／午安／晚安）、`getDashboardStats` 補上後端權限；另新增文件 14–19（權限矩陣、反思、無障礙、技術選型、錯誤分類、家校通知）。v1.8 需重新部署 GAS（`health` 應回 `1.8`），不必重跑 `setupDatabase()`。

**v1.7**：登入頁新增**隱私政策同意勾選**（未勾選不可登入，後端同步檢查）、**連續 5 次失敗鎖定 15 分鐘**、**30 分鐘無操作自動登出**、帳號前後空白與大小寫自動正規化；新增 `privacy.html` 隱私政策頁與 `3-docs/13_隐私政策.md`。v1.7 需重新部署 GAS（`health` 應回 `1.7`），不必重跑 `setupDatabase()`。
**v1.6**：密碼改為**加鹽 SHA-256 雜湊**（管理員也看不到密碼）、舊明文資料登入時自動升級、附《學校 SQL 適配方案》；v1.6 需重新部署 GAS 並執行一次 `migratePasswords()`。
**v1.5**：活動列表新增**多維篩選**（類別／地點／活動日期區間）與**雙向排序**（時間近→遠／遠→近、資格範圍大→小／小→大）；後台「報名與點名」的活動選擇器可依**關鍵字**與**狀態**（進行中／未進行／已結束）篩選，並顯示狀態徽章。v1.5 全部是前端改動，**GAS 不需重新部署**。
**v1.4**：報名／取消改為導覽列下方的**全寬橫幅**（含「查看我的活動」連結、5.2 秒進度條，手機滿版）；修正「新增活動」彈窗在 GitHub Pages 上**灰屏卡住**的圖層問題；「今日」與月曆初始月份改以**伺服器時間**為準；本機示範伺服器可用 `CES_NOW` 固定時鐘方便示範與測試。

---

## 二、專案結構

```
CampusEventSystem/
├── 1-frontend/                 純靜態前端（可直接部署到 GitHub Pages）
│   ├── login.html              登入頁
│   ├── dashboard.html          主頁：日曆 + 即將舉行活動
│   ├── events.html             活動列表：搜尋 / 四 Tab / 多維篩選（類別、地點、日期）與排序
│   ├── event_detail.html       活動詳情：報名 / 取消 / 候補
│   ├── admin.html              活動管理、報名名單與點名、用戶權限
│   ├── stats.html              數據報表（Chart.js 圖表）
│   └── assets/
│       ├── css/style.css       全站樣式（共用）
│       ├── js/api.js           與後端通訊的封裝（唯一後端入口）
│       ├── js/auth.js          登入狀態與共用 UI（導航、toast、對話框）
│       ├── js/calendar.js      日曆元件（dashboard 用）
│       ├── js/event.js         活動列表與詳情頁邏輯
│       ├── js/admin.js         後台管理邏輯
│       └── img/logo.png        Logo
├── 2-backend/                  Google Apps Script 後端（9 個 .gs 檔）
│   ├── 01_Code.gs              doGet / doPost 入口與 action 路由
│   ├── 02_Auth.gs              登入驗證與權限檢查
│   ├── 03_Events.gs            活動 CRUD、EventID 生成
│   ├── 04_Registrations.gs     報名核心邏輯、候補遞補、點名
│   ├── 05_Stats.gs             儀表板統計
│   ├── 06_Triggers.gs          每日定時觸發器（郵件提醒）
│   └── 07_Utils.gs             Sheet 讀寫、JSON 回應、日期與 ID 工具
├── 3-docs/                     文件（見下表）
├── 4-local-demo/               本機示範伺服器（不需要 Google 帳號即可先玩）
│   ├── server.js               零依賴 Node.js mock 後端 + 靜態網站伺服器
│   └── README.md               本機執行說明
└── .github/workflows/deploy-pages.yml   GitHub Actions：自動部署前端到 Pages
```

### 文件索引（3-docs）

| 檔案 | 內容 |
| --- | --- |
| `01_数据库结构说明.md` | 5 張工作表（Users / Events / Registrations / Holidays / Parents）的欄位、關係與初始化步驟 |
| `02_网站结构图.png` | 網站結構圖（頁面、共享資源、後端與資料庫的關係） |
| `03_测试账号.txt` | 測試帳號密碼 + 建議示範路線 |
| `04_运行说明.md` | 兩種啟動方式（本機示範 / 真正部署到 Google）+ 排錯 |
| `05_API契约与数据字典.md` | **開發契約**：所有 action、請求／回應格式、錯誤碼、欄位定義 |
| `06_GitHub实战教程.md` | 由零開始的 GitHub 實戰教程（推送、分支、PR、Actions、Pages…） |
| `07_测试报告与验收.md` | 自動化測試結果（**190/190，Chrome 與 Edge 皆通過**）、手動驗收腳本、已修問題與已知限制 |
| `08_GitHub使用教學.md` | 從註冊 GitHub、推上專案、啟用 Pages 到日常 commit 的完整教學 |
| `09_系统架构说明.md` | **系統架構白皮書**：分層架構、25 個 API 權限表、資料模型、狀態機、報名/取消/點名流程、設計決策與部署拓撲（含 mermaid 圖，適合直接放進 SBA 報告） |
| `10_系统架构图.html` | **互動式架構圖**（單一 HTML，離線可用）：可直接給評審看，也可匯出 PNG 放進報告 |
| `12_学校SQL适配方案.md` | **學校 SQL 適配方案**：三種驗證模式（同步雜湊／委派 `sp_verify_user`／SSO）、SQL 建表與預存程序、Sheets→SQL 遷移路徑、安全清單（含通告→家長 Email／SMS／eClass 說明） |
| `11_用户手册.md` | **使用手冊**：登入、三角色操作步驟、報名／候補／撞期／取消、老師點名、統計、FAQ、手機版、名詞表、五分鐘驗收 |
| `13_隐私政策.md` | **隱私政策**：收集什麼／用途／保存期／安全措施／你的權利，與 `1-frontend/privacy.html` 對應（含與程式實作的對照表） |
| `14_权限矩阵.md` | **權限矩陣**：三種角色能／不能做什麼、22 個 action 的後端檢查位置、介面權限、已知限制 |
| `15_反思.md` | **專題反思**：遇到什麼、改變了什麼做法、若重做會怎樣 |
| `16_无障碍与安全取舍.md` | **無障礙**：找到 9 個問題、如何定義（WCAG）、如何解決、5 條取捨、未做的部分 |
| `17_技术选型对比.md` | **10 條技術選型**：每條「一句話答問」＋優點／缺點／成本／何時切換 |
| `18_错误分类与案例分析.md` | **錯誤分類**：語法 4 例、語義 8 例、邏輯 10 例，附檢測方法與統計 |
| `19_家校通知接口设计.md` | **家長通知**：資料流、學校 SQL 表與 `sp_get_parent_contacts`、API 契約、eClass 洽談問題（含「做不到的原因」）、隱私與限制 |
| `20_浏览器测试判定标准.md` | **瀏覽器測試判定標準**：Chrome／Edge 版本、PASS/FAIL 定義、重現指令、失敗記錄格式（可直接貼報告） |
| `21_全量回归测试报告.md` | 全量回歸：本機環境 vs 測試環境、197 項結果、功能覆蓋矩陣、重現步驟 |
| `22_API接口手册.md` | 25 個 API 的人話版說明（接受什麼／回傳什麼／底層調用／資料怎麼用） |
| `23_密码与加密方案说明.md` | 密碼儲存方案（加鹽 SHA-256 vs PBKDF2／bcrypt／SSO）與取捨 |
| `25_新手使用教學.md` | **完全新手教學**：三種角色逐步操作＋34 張圖（含手機版、錯誤訊息對照、驗收清單），圖片相對路徑可直接在 GitHub 預覽 |
| `26_未出席管理.md` | v1.14 未出席管理：流程、定義、資料表、通知模板、SQL、驗收 |
| `screenshots/` | 49 張實際執行截圖（登入、主頁、列表、詳情、後台、點名、統計、手機版、v1.4 橫幅、v1.5 篩選、v1.7 隱私與鎖定、v1.8 匯出與通知） |

---

## 二之一、架構一眼看懂

![系統架構圖](3-docs/screenshots/28-architecture-diagram.png)

- **前端（瀏覽器）**：6 個靜態頁面共用 `assets/`（`style.css`、`api.js`、`auth.js`、`calendar.js`、`event.js`、`admin.js`）。沒有任何建置步驟，GitHub Pages 直接托管。
- **唯一的後端出入口**：`api.js` 把請求送到「後端根網址」，其餘頁面只呼叫 `api.js`。所以切換「本機 mock ↔ GAS 雲端」只改一個常數（或 `localStorage.ces_api_base`）。
- **Google Apps Script 單入口**：`doGet`／`doPost` 收到 `action` 後分派到 25 個 API；9 個 `.gs` 分別負責路由、認證、活動、報名、統計、觸發器、工具。
- **資料庫＝Google 試算表 5 張工作表**：`Users`（帳號角色）、`Events`（活動與資格）、`Registrations`（報名、候補、出席）、`Holidays`（紅日）。刪除採軟刪除（`Status=Cancelled`），歷史不會消失。
- **時間只有一個來源**：後端回傳 `now`，前端用它決定「今日」、月曆初始月份與報名／點名按鈕狀態，避免瀏覽器時區造成前後端判斷不一致（v1.4）。
- **詳細版**：`3-docs/09_系统架构说明.md`（含權限矩陣、狀態機、報名八步流程、設計決策）；互動式版本：`3-docs/10_系统架构图.html`。

---

## 三、快速開始（最快的玩法：本機示範，零設定）

需要先安裝 [Node.js](https://nodejs.org/)（LTS 版本即可）。

```powershell
cd CampusEventSystem
node 4-local-demo\server.js
```

然後打開瀏覽器：<http://127.0.0.1:8787>

伺服器同時提供前端網頁（`1-frontend`）與 mock API，內建種子資料，所有功能（報名、候補、撞期、點名、統計）都可以立即操作。

示範帳號：

| 帳號 | 密碼 | 角色 |
| --- | --- | --- |
| `U001` | `admin123` | 管理員（陳主任） |
| `T001` | `teacher123` | 老師（李老師，美術學會／義工團） |
| `T002` | `teacher123` | 老師（黃老師，體育學會） |
| `S2201` | `student123` | 學生（王小明 5A，S5 幹事） |
| `S2202` | `student123` | 學生（李小花 5B） |
| `S2203` | `student123` | 學生（張大文 4A） |
| `S2204` | `student123` | 學生（陳小美 6A） |
| `S2205` | `student123` | 學生（林小強 4B） |

> 想看「撞期警告」：用 S2201 登入 → 報名「20261020b」（S2201 已報了同日 20261020a）。
> 想看「候補」：用 S2205 報名「20261021a」（該活動只有 2 個正式名額，會被放入候補）。

---

## 四、部署到真正的 Google（雲端）

1. 依 `3-docs/01_数据库结构说明.md` 建立一份 Google 試算表（5 張工作表，或直接跑 setupDatabase()）。
2. 在試算表「擴充功能 → Apps Script」貼上 `2-backend` 的 9 個 `.gs` 檔（`01_Code`～`10_Account`）。
3. 執行 `setupDatabase` 初始化資料 → 部署為網頁應用程式（存取權限：任何人）。

   > **v1.1 升級提醒**：Events 工作表多了第 R 欄 `IsMandatory`，種子資料也更新了。由舊版升級時請重新執行一次 `setupDatabase()`（會重建工作表與種子），然後**重新部署** Web App（管理部署 → 編輯 → 版本：新版本），舊的 `/exec` 網址才會有新欄位與新錯誤碼。

   > **v1.2 升級提醒**：v1.2 沒有新增欄位（不用重建資料），但新增了 `previewEligibility` 動作、`ROLE_NOT_ALLOWED` 錯誤碼與 `totals.attendance` 統計欄位，**必須重新部署** Web App 才會生效（health 會回 `version: "1.2"`）。

   > **v1.4 升級提醒**：`getCalendarData` 的回應多了 `now`（讓「今日」與月曆初始月份以後端時間為準），**必須重新部署** Web App；同樣不用重跑 `setupDatabase()`。部署後 health 應回 `version: "1.4"`。
4. 把部署得到的 `/exec` 網址填入 `1-frontend/assets/js/api.js` 的 `GAS_API` 常數。
5. 前端可放到 GitHub Pages（本專案已附 Actions 工作流程）。

詳細圖文步驟見 `3-docs/04_运行说明.md`。

---

## 五、技術棧

- **前端**：HTML5 / CSS3 / 原生 JavaScript（ES6）、Bootstrap 5、FullCalendar 6、Chart.js 4
- **後端**：Google Apps Script（doGet / doPost + JSON API）
- **資料庫**：Google 試算表（5 張工作表，軟刪除以保留歷史）
- **版本控制與部署**：Git / GitHub、GitHub Actions、GitHub Pages

---

## 六、開發說明（給自己與組員）

- 所有前端頁面**只透過 `assets/js/api.js` 呼叫後端**，不直接寫 `fetch`。想切換「本機 mock」與「GAS 雲端」，只需改 `api.js` 裡的 `GAS_API`（或在瀏覽器 console 執行 `localStorage.setItem('ces_api_base', '...')`）。
- 所有 API 的請求／回應格式以 `3-docs/05_API契约与数据字典.md` 為準，前後端都必須遵守。
- 時間字串統一格式：`YYYY-MM-DD HH:mm`。
- 後端回應一律 HTTP 200，以 `{success:true,data}` 或 `{success:false,code,message}` 區分成功與失敗。

---

## 七、實際執行畫面

以下截圖全部由 headless Chrome 實際操作本機示範伺服器產生（完整 49 張見 `3-docs/screenshots/`）：

**學生主頁（月曆 + 統計 + 即將舉行；升旗禮帶「必須參加」紅徽章）**

![學生主頁](3-docs/screenshots/02-dashboard-student.png)

**活動列表（四個 Tab、資格與我的狀態；必須參加不可取消）**

![活動列表](3-docs/screenshots/03-events-student.png)

**撞期只警告、不攔截**

![撞期確認](3-docs/screenshots/05-detail-conflict-modal.png)

**必須參加活動的詳情頁**

![必須參加詳情](3-docs/screenshots/16-detail-mandatory.png)

**老師／管理員後台（資格改為點選式 chips）**

![老師後台](3-docs/screenshots/07-admin-teacher-list.png)

**新增活動：班級／年級／學會只能用點的（白名單）**

![新增活動表單](3-docs/screenshots/08-admin-event-modal.png)

**點名時序：活動未開始不可點名**

![未開始不可點名](3-docs/screenshots/15-admin-attendance-locked.png)

**數據報表（出席率只計已開始活動）**

![數據報表](3-docs/screenshots/11-stats.png)

**手機版：日曆可橫向滑動**

![手機主頁](3-docs/screenshots/12-mobile-dashboard.png)

**v1.2：老師／管理員帳號不參與報名（列表與詳情都沒有報名按鈕）**

![老師看活動列表](3-docs/screenshots/18-teacher-events.png)

![老師看活動詳情](3-docs/screenshots/19-teacher-detail.png)

**v1.2：新增活動表單可滾動 + 即時顯示「符合條件的學生 N 人」**

![資格人數預覽](3-docs/screenshots/20-admin-modal-small.png)

**v1.2：老師首頁統計卡改成「我負責的活動」視角**

![老師首頁](3-docs/screenshots/22-teacher-dashboard.png)

**v1.2：手機版後台活動清單不用左右滑**

![手機版後台](3-docs/screenshots/23-mobile-admin.png)

**v1.2：資格條件交集為空時給出紅色警告**

![資格交集為空](3-docs/screenshots/21-admin-eligibility-empty.png)

**v1.4：報名成功改為導覽列下方的全寬橫幅（含「查看我的活動」）**

![報名橫幅](3-docs/screenshots/24-register-banner.png)

**v1.4：手機版報名橫幅（375px 滿版，不撐寬頁面）**

![手機報名橫幅](3-docs/screenshots/25-register-banner-mobile.png)

**v1.4：修好圖層後的新增活動彈窗（不再灰屏，可直接點選 chips）**

![可操作的新增活動彈窗](3-docs/screenshots/26-admin-modal-clickable.png)

**v1.5：活動列表多維篩選（類別／地點／日期）＋雙向排序**

![活動列表篩選](3-docs/screenshots/29-events-filters.png)

**v1.5：點名頁可依關鍵字與狀態（進行中／未進行／已結束）篩選活動**

![點名頁活動篩選](3-docs/screenshots/30-admin-attendance-filters.png)

**v1.7：登入頁隱私政策同意（未勾選不能登入）**

![隱私政策勾選](3-docs/screenshots/31-login-privacy.png)

**v1.7：連續 5 次登入失敗鎖定 15 分鐘**

![登入鎖定](3-docs/screenshots/32-login-locked.png)

**v1.7：30 分鐘無操作自動登出並提示**

![逾時登出](3-docs/screenshots/33-session-expired.png)

**v1.7：隱私政策頁（收集什麼／用途／保存期限／安全措施）**

![隱私政策頁](3-docs/screenshots/34-privacy-page.png)

**v1.8：匯出 CSV 與家長通知（示範接口）**

![匯出與家長通知（示範）](3-docs/screenshots/35-admin-notify-preview.png)

![點名頁匯出按鈕](3-docs/screenshots/36-admin-export-button.png)

**v1.8：無障礙（跳至主要內容、aria-current）與動態招呼語**

![無障礙主頁](3-docs/screenshots/37-dashboard-a11y.png)

**v1.9：新增用戶（學校資料庫比對，帳號 S+學號、初始密碼 pw+生日）**

![新增用戶](3-docs/screenshots/38-admin-create-user.png)

**v1.9：重設密碼（Email 驗證碼雙重驗證）**

![重設密碼](3-docs/screenshots/39-admin-reset-password.png)

**v1.10：使用者管理（狀態欄、停用／啟用、軟刪除）**

![使用者管理](3-docs/screenshots/40-admin-users-status.png)

**v1.10：批次匯入新生（SQL／CSV，初始密碼只顯示一次）**

![批次匯入](3-docs/screenshots/41-admin-import-students.png)

**v1.10：管理員演示模式（標記事項＋原理說明）**

![演示模式](3-docs/screenshots/42-demo-mode.png)

![原理說明](3-docs/screenshots/43-demo-info.png)

> 測試結果：端到端 **190/190 全部通過（Chrome 187 與 Edge 187）**，另含 GAS 離線邊界測試 14/14、雜湊測試 17/17；詳見 `3-docs/07_测试报告与验收.md`。系統設計見 `3-docs/09_系统架构说明.md`，權限見 `14_权限矩阵.md`，技術選型見 `17_技术选型对比.md`。

---

*本專案為學校作業用途，資料為模擬資料。*

**v1.15：各級別參與與出席（年級篩選）**

![v1.15 各級別統計](3-docs/screenshots/48-stats-by-grade.png)

**v1.15：只看 S5 年級**

![v1.15 年級篩選](3-docs/screenshots/49-stats-grade-filter.png)

**v1.11：家長名單改讀 Parents 工作表**

![v1.11 家長通知：資料來源 Parents 工作表](3-docs/screenshots/35-admin-notify-preview.png)

> `setupDatabase()` 會建立第 5 張表 `Parents`（StudentID／ParentName／ParentEmail／ParentPhone）；通知彈窗標示資料來源與筆數。
