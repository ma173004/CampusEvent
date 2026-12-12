# 學校 SQL 適配方案（v1.6）

> 校園活動管理系統 · 馬君霖 ICT SBA
> 這份文件回答三個問題：
> 1. 如果學校要求「帳號密碼以學校資料庫為準」，我們怎樣在不改學校系統的前提下做到？
> 2. 密碼為什麼不能讓管理員看到？我們用了什麼方法？
> 3. 現在的試算表版本，如何低成本遷移到 SQL？

---

## 一、先講結論

| 問題 | 我們的答案 |
| --- | --- |
| 學校不讓外部系統寫入／讀取 SQL？ | 用**中間層 API**（學校 IT 可控），GAS 只發 HTTPS 請求，不直接碰 SQL |
| 密碼怎樣驗證？ | 三種模式：①同步雜湊（最簡單）②委派驗證 `sp_verify_user`（最安全）③SSO（最理想） |
| 為什麼不能讓管理員看到密碼？ | 資料庫只存 `SHA-256(Salt + ':' + 密碼)`，**不可逆**；管理員只能「重設」不能「查看」 |
| 現在用 Sheets 是否會白做？ | 不會。API 已抽象成一組 action，換後端只需換 `api.js` 的一個常數 |

---

## 二、限制條件（先承認，再設計）

1. **不能改學校系統**：中學的學生資料庫（通常 SQL Server / MySQL）由校方或供應商維護，SBA 專案沒有寫入權限，也不應寫入。
2. **GAS 沒有資料庫驅動**：Google Apps Script 只能用 `UrlFetchApp` 發 HTTP，不能直接 `SELECT`。
3. **學校未必開放 SQL 對外**：多數學校只在校內網段開放 1433／3306，且不允許外部 IP 連入。
4. **資料保護**：學生的姓名、班別、Email、電話屬個人資料，必須符合《個人資料（私隱）條例》的最小必要原則。

👉 所以我們設計成「**系統自己有資料，學校 SQL 只作權威來源**」，兩者用排程或即時 API 對齊。

---

## 三、三種驗證模式（由易到難）

### 模式 A：同步雜湊（Sync Hash）— 本專案現在的做法已兼容

學校 SQL 內也存 `PasswordHash` + `Salt`（或由學校 IT 一次性計算），我們把該兩欄同步到 `Users` 表，登入時用**同一條公式**比對：

```
PasswordHash = SHA-256( Salt + ":" + password )
```

- 優點：GAS 完全不用連 SQL、登入速度最快、離線也可用。
- 缺點：密碼變更後要重新同步（可排程每小時）。
- 適合：學校願意提供「已雜湊」的密碼欄位（最理想的合作方式）。

### 模式 B：委派驗證（Delegated Verify）— 推薦示範

學校 IT 提供一支**只做驗證**的 API（或預存程序），我們把使用者輸入傳過去，只取回「對／錯」：

```
GAS login_() --HTTPS--> 中間層 API（校內網段） --參數化--> SQL: sp_verify_user
```

中間層用 Node + `mssql`（或 ASP.NET）實作，**只回傳布林值**，不回傳任何個資：

```js
// middleware/verify.js（示意：參數化查詢，防 SQL Injection）
const sql = require('mssql');
app.post('/api/verify-student', async (req, res) => {
  const { studentId, password } = req.body;
  const pool = await sql.connect(config);           // 連線字串只存在伺服器端
  const r = await pool.request()
    .input('sid', sql.NVarChar(20), studentId)      // ← 參數化，不是字串拼接
    .input('pwd', sql.NVarChar(100), password)
    .execute('sp_verify_user');                     // 由 DBA 預先建立
  res.json({ ok: r.recordset[0].is_valid === 1 });
});
```

GAS 端（`02_Auth.gs` 的替代分支）：

```javascript
function verifyViaSchoolSql_(studentID, password) {
  var res = UrlFetchApp.fetch(CONFIG.SCHOOL_SQL_VERIFY_URL, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ studentId: studentID, password: password }),
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) return false;
  var body = JSON.parse(res.getContentText());
  return body && body.ok === true;
}
```

- 優點：學校系統是唯一權威、我們不保存任何密碼。
- 缺點：需要學校開放一支 API、校內外網絡要打通；學校系統停機時無法登入。
- 折衷：**快取 15 分鐘**（登入成功後在 CacheService 記住 userID），減少呼叫次數。

### 模式 C：單一登入（SSO）— 最理想但最難談

用學校的 Google Workspace（`@school.edu.hk`）或 eClass SSO：

- GAS 可以用 `Session.getActiveUser().getEmail()` 取得 Google 身分（部署在學校網域時有效）。
- 優點：完全不用密碼、自動跟隨學校停權。
- 缺點：依賴學校 IT 設定；本機示範與公開 GitHub Pages 無法使用。

---

## 四、對應的 SQL 物件（可直接交給 DBA）

```sql
-- 1) 使用者表（示意）
CREATE TABLE dbo.AppUser (
  UserID       NVARCHAR(20)  NOT NULL PRIMARY KEY,
  Name         NVARCHAR(50)  NOT NULL,
  Role         VARCHAR(10)   NOT NULL,        -- Student / Teacher / Admin
  PasswordHash CHAR(64)      NOT NULL,        -- SHA-256 hex
  Salt         CHAR(32)      NOT NULL,        -- 每使用者獨立
  Email        NVARCHAR(100) NULL,
  ClassName    NVARCHAR(10)  NULL,
  Grade        NVARCHAR(10)  NULL
);

-- 2) 驗證（參數化；只回布林）
CREATE OR ALTER PROCEDURE dbo.sp_verify_user
  @sid NVARCHAR(20), @pwd NVARCHAR(100)
AS
BEGIN
  SET NOCOUNT ON;
  SELECT CAST(CASE WHEN HASHBYTES('SHA2_256',
             CONVERT(NVARCHAR(64), Salt) + N':' + @pwd) = PasswordHash
         THEN 1 ELSE 0 END AS BIT) AS is_valid
  FROM dbo.AppUser WHERE UserID = @sid;
END

-- 3) 重設密碼（管理員只能重設，不能查看）
CREATE OR ALTER PROCEDURE dbo.sp_set_password
  @sid NVARCHAR(20), @newPwd NVARCHAR(100), @salt CHAR(32)
AS
BEGIN
  UPDATE dbo.AppUser
     SET PasswordHash = CONVERT(CHAR(64), HASHBYTES('SHA2_256',
           CONVERT(NVARCHAR(64), @salt) + N':' + @newPwd)),
         Salt = @salt
   WHERE UserID = @sid;
END
```

> 為什麼雜湊而不是加密？雜湊是**單向**的：即使資料庫被偷走，也無法還原密碼。
> 加鹽（Salt）令同一個密碼在不同使用者身上有不同雜湊值，防止彩虹表與「多位同學同一密碼」被一次猜破。

---

## 五、Sheets → SQL 的遷移路徑（為什麼現在不用急）

| 階段 | 資料庫 | 觸發條件 | 工作量 |
| --- | --- | --- | --- |
| 現在（測試期） | Google 試算表 | 交功課、只有幾十個使用者 | 0 |
| 穩定期 | Sheets + 每日備份 | 使用者 < 500、活動 < 200 | 低 |
| 正式上線 | 學校 SQL（唯讀同步）＋ Sheets 作快取 | 全校推行、與學校系統整合 | 中 |
| 長期 | 中間層 API + SQL | 有 IT 支援、需審計紀錄 | 高 |

**為什麼遷移成本低？** 因為前端只認 `api.js` 的一組 action（`login`／`getEvents`／`registerEvent`…），
換後端只需把 `window.API.GAS_API` 指向新的中間層；頁面、JS、CSS 一行都不用改。
資料表結構也刻意與 SQL 對齊（`UserID`、`EventID`、`RegID` 為主鍵，時間用文字 `YYYY-MM-DD HH:mm`）。

---

## 六、安全設計的清單（本專案已做／待做）

| 項目 | 狀態 | 說明 |
| --- | --- | --- |
| 傳輸加密 | ✅ | GitHub Pages／GAS 全站 HTTPS（TLS）；本機示範除外 |
| 密碼儲存 | ✅ v1.6 | 加鹽 SHA-256，資料庫看不到明文 |
| 登入錯誤不洩漏 | ✅ | 帳號不存在與密碼錯誤同一提示（防帳號列舉） |
| SQL 注入 | ✅ 設計上 | 中間層只用參數化查詢；GAS 不拼接 SQL |
| 權限檢查 | ✅ | 每次請求以 `userID` 查角色，伺服器端判斷（不信任前端隱藏按鈕） |
| 登入失敗鎖定 | ✅ v1.7 已完成 | 5 次失敗鎖 15 分鐘（GAS `CacheService`、mock `Map`）；鎖定期間正確密碼也拒絕 |
| 逾時自動登出 | ✅ v1.7 已完成 | 30 分鐘無操作 → `login.html?expired=1`；前端 `CES_AUTH.isIdleExpired()`、每次 API 成功續期 |
| 個人資料欄位 | ✅ v1.7 已完成 | 只收集必要欄位；`privacy.html` + `3-docs/13_安全与隐私.md` + 登入勾選框（後端回 `PRIVACY_NOT_ACCEPTED`） |
| 稽核紀錄 | ⏳ 未來 | 誰在何時改了哪一筆（SQL 版可加 `AuditLog`） |

---

## 七、如果學校要「通告 → 家長」？

| 路徑 | 做法 | 限制 |
| --- | --- | --- |
| Email | GAS `MailApp.sendEmail`（本專案 `06_Triggers.gs` 已有每日提醒） | 需要家長 Email；大量發送有配額 |
| SMS | 需第三方網關（Twilio／本地供應商）＋ 家長電話 | 有成本、要同意書 |
| eClass | 向 eClass 商業團隊申請企業／合作夥伴 API | 需要學校帳戶與商業協議；無公開免費 API |
| 學校 SQL | 只讀取家長聯絡資料，發送仍走上面三種 | 需私隱同意與存取審計 |

本專案示範的是**架構可行性**：`06_Triggers.gs` 已把「活動 → 報名者 → Email」串起來，
換成 SMS 只需替換「發送器」這一行（`MailApp` → `UrlFetchApp` 打 SMS 網關），其餘流程不變。

---

## 八、測試證明（下一批 D 會補）

- 登入正確／錯誤／空白密碼 → 三種回應（已於 v1.6 完成 3 項）
- 資料庫檢查：明文 0 筆、雜湊 8 筆、Hash 長度 64、Salt 長度 32（已完成）
- 登入失敗 5 次鎖定：第 6 次（正確密碼）回 `ACCOUNT_LOCKED`、剩餘 15 分鐘（已完成）
- 匯出 CSV 後檢查欄位不含 Password／PasswordHash（C 完成後補）

---

## 九、一句話答問（被老師問時用）

> 「我們沒有改學校系統：測試期用 Google 試算表，密碼以加鹽 SHA-256 儲存、管理員也看不到；
> 正式上線時只要學校提供一支驗證 API（或同步雜湊欄位），前端一行都不用改，
> 因為所有資料存取都收斂在 `api.js` 這一層。」

> 家長通知的完整接口設計（含 SQL schema、存儲過程、eClass 洽談清單）已獨立成 [19_家校通知与未出席.md](19_家校通知与未出席.md)，並在 v1.8 以 `notifyParents` 示範模式實作。

---

## 九、v1.9：帳號管理用到學校 SQL 的地方

```sql
-- 新增用戶：以學生編號查姓名／班別／年級／Email（對應 10_Account.gs lookupSchoolStudent_）
EXEC sp_get_student_profile @StudentNo = '2206';

-- 建立系統帳號（初始密碼不在 SQL 明文中，由程式產生加鹽雜湊）
INSERT INTO AppUsers (UserID, Name, Role, ClassName, Grade, Email, PasswordHash, Salt, CreatedAt)
VALUES ('S2206', N'黃家豪', 'Student', '5A', 'S5', 's2206@school.edu.hk', '<hash>', '<salt>', GETDATE());

-- 重設密碼紀錄（稽核用；驗證碼本身只存雜湊於快取）
INSERT INTO PasswordResetLog (UserID, RequestedBy, Channel, CodeHash, ExpiresAt, Attempts, Status)
VALUES ('S2206', 'U001', 'email', '<codeHash>', DATEADD(MINUTE, 10, GETDATE()), 0, 'pending');
```

要點：

- **生日不落地**：只用來推導初始密碼 `pw+生日`，不寫進資料表；正式系統建議改成一次性隨機密碼。
- **驗證碼不落地**：只把 `SHA256(salt:code)` 放快取，過期即失效。
- **可稽核**：正式環境把 `PasswordResetLog` 寫進學校 SQL，管理員可查誰在何時為誰重設。

---

## 未出席管理（v1.14）

```sql
-- 未出席名單（含家長聯絡）
EXEC sp_get_absentees @EventID = '20260925a';

-- 發送未出席通知（Email＋SMS）
EXEC sp_send_absence_notice @EventID = '20260925a', @Channel = 'both';

-- 跟進狀態
EXEC sp_set_absence_followup @EventID = '20260925a', @UserID = 'S2204',
     @Status = '請假', @Note = '家長已回覆：病假', @ActorID = 'T002';

-- 通知紀錄（稽核）
SELECT * FROM NotificationLog WHERE EventID = '20260925a' ORDER BY SentAt DESC;
```

> GAS 版以 `09_Absence.gs` 直接讀寫 Sheets，SQL 版只需把同名函式換成上述預存程序，前端完全不變。
