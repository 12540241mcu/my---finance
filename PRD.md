# WealthNote（個人資產與財務管理系統）產品需求文件（PRD）

| 文件項目 | 內容 |
| --- | --- |
| **產品名稱** | WealthNote（個人資產與財務管理系統，Repository：`my---finance`） |
| **文件版本** | v1.1（涵蓋 MVP P0 核心功能、5 項進階擴充功能、PWA 與台股報價自動化排程） |
| **最後更新日期** | 2026-12-30 |
| **基準幣別** | 新台幣（TWD，支援 7 種幣別換算） |
| **部署與執行環境** | GitHub Pages 靜態託管（HashRouter `#/`）＋ Firebase Spark 免費方案 ＋ GitHub Actions |

---

## 1. 產品概述與定位

### 1.1 產品定位與開發目標
**WealthNote** 是一款**免費、無廣告、零第三方追蹤、隱私優先、手機單手好操作**的個人資產與財務管理 PWA（Progressive Web App）。

市面多數記帳軟體偏向單純流水帳或充斥付費牆與廣告，而券商 App 則缺乏跨帳戶資產統整與資金加權年化報酬率（XIRR）追蹤。WealthNote 的核心開發目標為：
1. **降低記帳阻力**：以「10 秒單手快速記帳」為日常入口，搭配週期性收支與離線寫入佇列，確保使用者能長期持續記帳。
2. **統整跨帳戶全資產**：在同一視圖整合現金、銀行活定存、外幣、信用卡、貸款、手動估值資產與台股／ETF 投資市值，即時呈現真實淨資產與歷史淨值走勢。
3. **提供可追溯的專業財金計算**：所有金額採「整數最小單位」避免浮點數誤差，所有投資績效皆以純函式依交易紀錄即時演算（平均成本法＋XIRR）並支援點擊展開完整數學公式與代入數值，杜絕黑箱數字。
4. **維持零伺服器維運成本**：善用 Firebase Spark 免費方案、GitHub Pages 與 GitHub Actions 排程抓取台灣官方免費 OpenAPI 報價與台銀匯率，完全無須付費 Cloud Functions（Blaze 方案）。

### 1.2 基準幣別與多幣別規範
- **基準幣別**：新台幣（`TWD`），所有總覽指標（淨資產、月收支、預算、資產配置、投資組合彙總）皆統一換算為 TWD 整數（元）顯示。
- **支援幣別**：`TWD`、`USD`、`JPY`、`EUR`、`HKD`、`GBP`、`CNY` 共 7 種幣別（定義於 `src/types/finance.ts` 與 `src/features/accounts/accountConstants.ts`）。
- **整數最小單位（`MinorUnit`）**：`TWD`、`JPY` 以 1 元儲存（指數 `0`）；`USD`、`EUR`、`HKD`、`GBP`、`CNY` 以 1 分儲存（指數 `2`，例如 US\$12.34 存為 `1234`），杜絕 JavaScript 二進位浮點精度問題。

### 1.3 目標使用者與核心使用情境

| 使用者族群 | 核心痛點 | WealthNote 對應使用情境 |
| --- | --- | --- |
| **大學生與社會新鮮人** | 記帳步驟繁瑣容易放棄、月底常不知錢花去哪裡 | 結帳後點右下角常駐「＋」於 10 秒內完成記帳；透過本月預算進度條（80%/100% 提醒）與上月收支對比控管開銷。 |
| **台股／ETF 定期定額投資人** | 券商損益未計入配息或跨券商持股，不知真實年化報酬率 | 於投資頁記錄買賣、手續費、證交稅、現金股利、配股與分割；系統每日自動抓取 TWSE／TPEx 收盤價並即時算出平均成本、總報酬率與 XIRR。 |
| **多帳戶與外幣資產管理者** | 存款、外幣、信用卡負債、保險與股票分散各處，無法掌握淨資產與股債比例 | 建立多幣別帳戶與手動估值資產，每日自動記錄淨值快照繪製走勢圖，並透過資產配置圖表與單筆加碼再平衡計算器維持目標比例。 |

---

## 2. 核心功能需求（MVP / P0）

### 2.1 F0 身份驗證與新戶初始化
- **對應檔案**：`src/features/auth/AuthContext.tsx`、`src/features/auth/LoginPage.tsx`、`src/services/user.service.ts`
- **功能說明**：
  - 採 Firebase Authentication Google 單一登入，不另設密碼系統，僅用於識別個人專屬雲端資料空間。
  - 新使用者首次登入時，由 `ensureUserProfile` 以 Firestore `writeBatch` 原子建立使用者主檔（`users/{uid}`）、2 個預設帳戶（`現金錢包`、`主要活存帳戶`）與 13 個預設收支分類（8 項支出、5 項收入），開箱即可開始記帳。
- **操作流程**：進入系統未登入 → 顯示品牌介紹與隱私承諾登入頁 → 點擊「使用 Google 帳號登入」→ 驗證成功後初始化個人帳本並導向首頁 `/#/`。

### 2.2 F1 快速記帳、交易管理與月報
- **對應檔案**：`src/components/layout/AppShell.tsx`、`src/features/transactions/QuickTransactionSheet.tsx`、`src/features/transactions/TransactionsPage.tsx`、`src/features/transactions/CategoryBreakdownChart.tsx`、`src/features/categories/CategoriesPage.tsx`、`src/domain/balance.ts`、`src/services/transactions.service.ts`、`src/services/categories.service.ts`
- **功能說明**：
  - **10 秒快速記帳**：所有頁面右下角皆常駐「＋」懸浮按鈕，點擊彈出行動優先底部抽屜（`QuickTransactionSheet`）；必填僅「金額」與「類別」，自動聚焦金額欄位喚起數字鍵盤，日期預設今日（`Asia/Taipei`）、帳戶自動預選上次使用帳戶（`settings.lastUsedAccountId`），備註與標籤預設收合。
  - **4 種交易類型**：支援 `expense`（支出）、`income`（收入）、`transfer`（轉帳，含跨幣別轉入金額與轉帳手續費）、`adjust`（餘額調整）。
  - **月報與篩選**：於 `/#/transactions` 支援月份切換（`YYYY-MM`）、關鍵字／類別／帳戶多重篩選、依日期分組之交易明細（點擊任一筆可編輯或刪除），以及 ECharts 環形類別佔比圖表與支出／收入類別排行。
  - **分類管理（`/#/categories`）**：支援新增、改名、調色、拖拉／上下排序與封存分類。
- **關鍵規則與計算邏輯**：
  - 月報統計（`calculateMonthlyCashflow`）**嚴格排除 `transfer` 與 `adjust`**，僅統計 `expense` 與 `income`，並透過 `fxRates` 換算為 TWD 整數元，避免內部轉帳虛增收支。
  - **已使用分類保護**：刪除分類前於 `deleteCategoryIfUnused` 查詢 `transactions` 確認是否已引用；已有歷史交易之分類禁止刪除，須改採 `isArchived: true` 封存以保留歷史月報完整性。
  - **離線冪等提交**：新增交易時預先產生唯一文件 ID 搭配 `commitOfflineSafe`，斷網時由 Firestore `persistentLocalCache` 立即寫入本機 IndexedDB 並樂觀更新畫面，恢復連線後自動同步且不重複建立。
- **操作流程**：點右下角「＋」→ 輸入金額 → 點選類別按鈕 → 點「儲存記帳」完成（≤ 3 步驟）；至 `/#/transactions` 切換「交易明細」與「月報類別與對比」檢視全月收支結構。

### 2.3 F2 資產總覽、每日淨值快照與淨值走勢
- **對應檔案**：`src/features/dashboard/DashboardPage.tsx`、`src/features/accounts/AssetsPage.tsx`、`src/features/accounts/ManualAssetFormSheet.tsx`、`src/features/accounts/NetWorthTrendChart.tsx`、`src/domain/balance.ts`、`src/services/assets.service.ts`、`src/services/snapshots.service.ts`
- **功能說明**：
  - **首頁儀表板（`/#/`）**：遵循精簡 4 張主卡片原則（淨資產總覽黑曜石主卡、本月收支與預算卡、資產配置卡、智慧提醒卡），開啟 App 即掌握財務全貌。
  - **手動估值資產**：支援新增無公開即時報價之資產（例如不動產、儲蓄險解約金、未上市資產），可設定估值日期、幣別、資產類別與是否計入淨資產。
  - **每日淨值快照與走勢圖**：資料載入完成後由 `useAutoDailySnapshot` 檢查今日（`Asia/Taipei`）是否已建立快照，未建立則自動寫入 `users/{uid}/snapshots/{yyyymmdd}`；於 `/#/assets?tab=trend` 以 ECharts 面積折線圖呈現 `1 個月 / 6 個月 / 1 年 / 全部` 淨值變化。
- **關鍵規則與計算邏輯**：
  - 核心公式：`淨資產 = 資產總額 − 負債總額`（`calculateNetWorthSummary`）。
  - 納入淨資產之未封存帳戶與手動資產，先依 `fxRates` 換算為 TWD 並加上各證券帳戶之投資部位最新市值（`calculateInvestmentMarketValueByAccountTwd`）；總額 `≥ 0` 計入 `totalAssetsTwd` 並歸類至對應 `byAssetClassTwd`，總額 `< 0`（如信用卡未繳帳款、貸款餘額）取絕對值計入 `totalLiabilitiesTwd`。
  - 若外幣帳戶缺少對應匯率，不中斷計算，暫以 `0` 計入並於首頁「提醒」卡片列出缺少匯率之幣別。
- **操作流程**：進入首頁檢視淨資產／資產總額／負債總額 → 點擊「淨值走勢 →」進入 `/#/assets?tab=trend` 切換時間區間；或於 `/#/assets` 新增手動估值資產。

### 2.4 F3 多幣別帳戶管理與餘額對帳
- **對應檔案**：`src/features/accounts/AssetsPage.tsx`、`src/features/accounts/AccountFormSheet.tsx`、`src/features/accounts/AdjustBalanceSheet.tsx`、`src/features/accounts/accountConstants.ts`、`src/services/accounts.service.ts`
- **功能說明**：
  - 支援 12 種帳戶類型（現金、活存／薪轉、高利活存、定存、外幣帳戶、台股／證券戶、ETF 帳戶、基金帳戶、信用卡、貸款／負債、其他資產、其他負債）、7 種幣別、9 種資產配置分類與資金期間標記（短期／中期／長期）。
  - 支援設定「是否計入淨資產」（如代管公積金可排除）、封存／解除封存，以及一鍵「餘額對帳調整」。
- **關鍵規則與計算邏輯**：
  - 帳戶原幣即時餘額採純整數累加（`calculateAccountBalanceMinor`）：
    $$\text{餘額} = \text{期初餘額} + \sum \text{收入} - \sum \text{支出} + \sum \text{調整} - \sum(\text{轉出} + \text{手續費}) + \sum \text{轉入}$$
  - 使用「餘額調整」（`AdjustBalanceSheet`）輸入銀行實際餘額時，系統自動計算差額並寫入一筆 `type: 'adjust'` 交易，保留完整對帳軌跡且不污染月收支報表。
- **操作流程**：進入 `/#/assets` → 點「新增帳戶」設定類型、幣別、期初餘額與所屬資產類別 → 點擊任一帳戶的「調整餘額」進行實帳校準。

### 2.5 F4 資產配置目標與偏離提醒
- **對應檔案**：`src/features/allocation/AllocationSection.tsx`、`src/features/allocation/AllocationTargetSheet.tsx`、`src/domain/allocation.ts`、`src/services/allocation.service.ts`
- **功能說明**：
  - 讓使用者依個人風險偏好自訂各資產類別的目標配置比例與偏離提醒門檻（預設 `5%`，即 `500 bps`，範圍 `0.5%～50%`）。
  - 自動將實際資產分佈與目標比例對比，超過門檻時於 `/#/assets?tab=allocation` 與首頁「提醒」卡片發出再平衡提醒。
- **關鍵規則與計算邏輯**：
  - 目標比例以基點（`BasisPoints`，`100% = 10000 bps`）儲存，前端 `validateAllocationTargets` 與 Firestore Security Rules 雙重強制檢核 `totalBps === 10000`，未達或超出 100% 皆禁止儲存並即時提示差額。
  - 偏離百分點：`driftBps = actualBps - targetBps`；當 `|driftBps| > thresholdBps` 時標記 `isOverThreshold = true`。
  - 僅計算金額與比例，**絕不推薦任何個股、ETF 或金融商品**，並附免責聲明。
- **操作流程**：進入 `/#/assets?tab=allocation` → 點「設定目標」調整各類別百分比至總和 100% → 儲存後即時檢視配置圖表、偏離度與再平衡金額試算。

### 2.6 F5 台股與 ETF 投資績效追蹤（平均成本法＋XIRR）
- **對應檔案**：`src/features/investments/InvestmentsPage.tsx`、`src/features/investments/TradeFormSheet.tsx`、`src/domain/portfolio.ts`、`src/domain/xirr.ts`、`src/services/trades.service.ts`、`src/services/market.service.ts`
- **功能說明**：
  - 支援記錄 5 種投資事件：`buy`（買進）、`sell`（賣出）、`cashDividend`（現金股利）、`stockDividend`（配股）、`split`（股票分割／反分割）。
  - 內建台股手續費（0.1425%，低消 NT\$20）與證交稅（一般股 0.3%／ETF 0.1%）快速試算鈕，並即時預覽「對投資人實際淨現金流」。
  - 自動結合 Firestore `marketPrices` 與 `fxRates` 計算單一標的與整體投資組合之持有市值、未實現損益、已實現損益、累計股利、總報酬率與資金加權年化報酬率（XIRR）。
- **關鍵規則與計算邏輯**：
  - **時間序重演（平均成本法）**：所有交易依 `tradeDate → createdAt → 類型優先序（split → stockDividend → buy → cashDividend → sell）` 重演，確保當日沖銷或除權息順序正確，且賣出股數不可超過當前持股。
  - **平均成本與損益**：買進成本含手續費與稅費；賣出淨額扣除手續費與證交稅，並按當下平均成本結轉成本基準計算已實現損益；配股增加股數攤低均價；股票分割將股數乘以 `splitRatio` 且總成本不變。
  - **XIRR 數值求解（`src/domain/xirr.ts`）**：依 Excel XIRR 標準（一年 365 天）合併同日現金流，採多初始值 **Newton-Raphson 法**求解，若未收斂自動退回 **二分法（Bisection）** 保證穩定收斂；不足兩筆正負現金流或同一日則回傳 `null`（顯示 `—`）。
  - **不可手動覆寫**：所有報酬率皆為衍生演算結果，100% 源自交易紀錄。
- **操作流程**：進入 `/#/investments` → 點「新增交易」填寫標的代號（如 `0052` 或 `0052.TW`）、股數、單價與費稅 → 儲存後於「持股績效」檢視總市值與各項報酬指標，或切換「交易紀錄」篩選與編輯。

### 2.7 F6 資料自主權與隱私保護
- **對應檔案**：`src/features/settings/MorePage.tsx`、`src/services/privacy.service.ts`、`src/lib/csv.ts`
- **功能說明**：
  - 全站零廣告、零第三方分析 SDK（無 GA / Pixel）。
  - 提供「下載完整備份（JSON）」、「匯出記帳明細（CSV）」與「匯出投資交易（CSV）」。
  - 提供「一鍵刪除帳號及所有資料」，保護使用者完整退出權。
- **關鍵規則與操作流程**：
  - CSV 輸出依 RFC-4180 規範跳脫逗號與換行，並加入 UTF-8 BOM（`\uFEFF`）確保 Windows Excel 開啟繁體中文不亂碼。
  - 永久刪除帳號須輸入確認字詞 `DELETE`，並先觸發 Google 重新驗證（`reauthenticateWithPopup`），確認身分後批次清空 `users/{uid}` 下全部 9 個子集合、刪除主檔，最後刪除 Firebase Auth 帳號。

---

## 3. 進階與額外加分功能清單

本專案除完成基礎個人財務 MVP 外，額外實作了 **10 項具實務深度與工程完整度的擴充功能**，可作為期末報告加分項與技術亮點展示：

| 編號 | 進階功能名稱 | 核心技術實作方式（實際檔案） | 使用者價值與期末報告亮點 |
| --- | --- | --- | --- |
| **E1** | **上月對比（Month-over-Month Comparison）** | `src/domain/balance.ts`（`calculateMetricMom`、`calculateMonthlyCashflowComparison`）、`src/services/snapshots.service.ts`（`calculateNetWorthMomDelta`）、`DashboardPage.tsx`、`TransactionsPage.tsx` | 首頁淨資產卡呈現較上月（或近期快照）增減；本月收支卡與記帳月報頁即時對比前一個月收入／支出／結餘與主要支出類別月增減。針對基準為 `0` 或無歷史資料時嚴格防呆，杜絕 `NaN` 與誤報 `0%`，並遵循台股／國際漲跌色彩語意。 |
| **E2** | **週期性收支與原子冪等入帳（Recurring Transactions）** | `src/domain/recurring.ts`、`src/services/recurring.service.ts`、`src/features/recurring/{RecurringRulesPage,RecurringRuleFormSheet,DueRecurringBanner}.tsx`、`firestore.rules` | 支援每月固定日（1～31 日，遇小月或平／閏年 2 月自動夾緊至月底）與每週固定星期規則；使用 Firestore `runTransaction` 搭配確定性交易 ID（`rec_{ruleId}_{yyyymmdd}`）與 `lastGeneratedDate` 實現雙重冪等防重複，支援「一鍵全部入帳」與「開啟 App 自動入帳」雙模式。 |
| **E3** | **收支預算進度條與 80%/100% 警戒提醒** | `src/domain/budget.ts`、`src/services/budgets.service.ts`、`src/features/budgets/{BudgetProgressCard,BudgetFormSheet}.tsx`、`firestore.rules` | 於 `users/{uid}/budgets/{yyyymm}` 儲存當月總預算與各分類預算，並以 `budgets/default` 提供每月預設模板自動套用及一鍵「複製上月預算」。採整數交叉乘法精準判定 80% 警示色（琥珀色）與 100% 超支提醒（紅色），同步連動首頁「提醒」卡片。 |
| **E4** | **資產配置視覺化圖表與單筆加碼再平衡計算器** | `src/features/allocation/AllocationCharts.tsx`、`AllocationSection.tsx`、`src/domain/allocation.ts`（`distributeIntegerByWeights`、`calculateRebalanceSimulation`） | 以 ECharts 打造「雙環圓環對比圖（外環實際／內環目標）」與「水平群組長條圖」，並於首頁卡片整合精簡圓環圖；計算器採「最大餘額法」消除 1 元尾差，支援「以現有總資產再平衡」與「新增投入金額（單筆加碼）—只買不賣／含買賣完整對齊」預覽試算，完全不改動真實交易。 |
| **E5** | **投資績效完整明細與 7 大公式展開抽屜** | `src/features/investments/PositionBreakdownDrawer.tsx`、`FormulaModalSheet.tsx`、`src/domain/portfolio.ts` | 點擊持股標題或任一績效指標（未實現損益、已實現損益、股利收入、總報酬率、年化 XIRR、平均成本、最新市值），即彈出可切換的明細抽屜：列出含手續費與證交稅之成本明細、數學公式＋實際代入數值算式、逐筆賣出結算明細表與 XIRR 折現現金流時間序列，實現 100% 可追溯。 |
| **E6** | **完整 PWA（可安裝、可控更新、離線快取與同步狀態）** | `vite.config.ts`、`index.html`、`src/features/pwa/{PwaContext,PwaStatusBar,PwaInstallCard}.tsx`、`public/pwa-*.png`、`scripts/generate-pwa-icons.mjs` | 採 `vite-plugin-pwa`（`registerType: 'prompt'`）搭配自製黑底白 `W` 標準／Maskable／iOS PNG 圖示，動態同步深淺色狀態列 `theme-color`；Header 即時顯示「已連線同步／同步中／離線記帳中」與「立即更新」按鈕；「更多」頁提供 Chrome／Edge 原生安裝按鈕與 iOS Safari 圖文加入主畫面教學。 |
| **E7** | **免費台股／ETF 每日收盤價與台銀匯率自動排程** | `scripts/update-prices.mjs`、`.github/workflows/update-prices.yml`、`src/lib/symbol.ts`、`src/services/market.service.ts` | 完全免付費 Cloud Functions，於 GitHub Actions 週一至週五 15:30（UTC 07:30）定時抓取 TWSE／TPEx 官方 OpenAPI 與台銀匯率 CSV；內建**近 10 日休市歷史回查**（TWSE `MI_INDEX`／TPEx `dailyQuotes`）與防舊價覆蓋保護；並建立統一代號正規化（`0052.TW`／`0052.TWO`／`0052` → `0052`）與 `workflow_dispatch` 手動觸發測試。 |
| **E8** | **深淺色主題與台股／國際漲跌配色切換** | `src/styles/globals.css`、`src/features/auth/AuthContext.tsx`、`MorePage.tsx` | 支援「跟隨系統／淺色／深色」三模式並同步更新 PWA 狀態列色碼；透過 CSS 變數 `--wn-gain` / `--wn-loss` 與 `data-stock-color` 屬性一鍵切換台股紅漲綠跌與國際綠漲紅跌，貫穿首頁、記帳月報、上月對比與投資損益。 |
| **E9** | **完整 JSON 備份與 Excel 相容 CSV 匯出** | `src/services/privacy.service.ts`、`src/lib/csv.ts`、`src/domain/__tests__/csv.test.ts` | 一鍵匯出包含個人設定與全 9 個子集合之結構化 JSON（遞迴轉換 Firestore Timestamp），以及附 UTF-8 BOM 的記帳／投資明細 CSV，讓使用者隨時可用 Excel 做二次分析或異地備份。 |
| **E10** | **純函式領域層（DDD）與自動化 CI 單元測試** | `src/domain/*.ts`、`src/domain/__tests__/*.test.ts`（7 支測試檔）、`.github/workflows/deploy.yml` | 將所有金融運算抽離為零 React／Firebase 依賴的純 TypeScript 模組，涵蓋金額換算、帳戶餘額、上月對比、預算邊界、週期月底夾緊、再平衡分配、平均成本法與 XIRR 精度等 7 組 Vitest 單元測試；每次推送至 `main` 均須通過 `tsc` 型別檢查與 `vitest` 測試方得自動建置部署。 |

---

## 4. 系統架構與技術堆疊

### 4.1 系統架構總覽
本系統採用**無伺服器靜態前端＋雲端 BaaS＋CI/CD 自動化排程**架構：前端以 React SPA 結合分層設計（`features` UI 層 → `services` 資料存取層 → `domain` 純金融邏輯層），直接透過 Firebase SDK 與 Cloud Firestore 通訊；每日公開市場報價與匯率則由 GitHub Actions 執行 Node.js 管理員腳本定時寫入，達到零伺服器維運成本。

```mermaid
flowchart LR
  User["使用者瀏覽器 / 手機 PWA"] -->|"HTTPS + HashRouter (#/)"| GHPages["GitHub Pages 靜態託管"]
  User -->|"Google OAuth"| FirebaseAuth["Firebase Authentication"]
  User <-->|"即時讀寫 + IndexedDB 離線快取"| Firestore["Cloud Firestore (Spark 免費方案)"]
  GHA_Deploy["GitHub Actions (deploy.yml)"] -->|"typecheck + test + build"| GHPages
  GHA_Price["GitHub Actions (update-prices.yml)"] -->|"TWSE / TPEx OpenAPI + 10日回查"| TWMarket["台灣證交所 / 櫃買中心 / 台灣銀行"]
  GHA_Price -->|"firebase-admin 寫入 marketPrices & fxRates"| Firestore
```

### 4.2 技術堆疊清單（核對自 `package.json` 與 `scripts/package.json`）

| 層級 | 技術／套件 | 版本 | 用途說明 |
| --- | --- | --- | --- |
| **核心框架** | React / React DOM | `^19.0.0` | 元件化前端 UI 開發 |
| **型別語言** | TypeScript | `~5.7.3` | 全專案嚴格模式（`strict`、`noUnusedLocals`、`noUnusedParameters`） |
| **建置工具** | Vite | `^6.1.0` | 快速開發伺服器、程式碼分割（`manualChunks` 分離 react／firebase／echarts） |
| **路由管理** | React Router DOM | `^7.1.5` | `HashRouter`（`#/`）完全相容 GitHub Pages 子路徑靜態部署 |
| **樣式與元件** | Tailwind CSS v4 / Radix UI / Lucide React | `^4.0.6` / Dialog 等 / `^0.475.0` | 手機優先 RWD、深淺色主題、無障礙底部抽屜與圖示 |
| **狀態與快取** | TanStack React Query | `^5.66.0` | 伺服器狀態快取、樂觀更新與寫入狀態監測（`useIsMutating`） |
| **資料視覺化** | Apache ECharts（Tree-Shaken `echarts/core`） | `^5.6.0` | 月報類別環形圖、淨值走勢面積折線圖、資產配置雙環圖與水平長條圖 |
| **PWA 引擎** | `vite-plugin-pwa`（Workbox） | `^0.21.1` | Web App Manifest 生成、靜態資源預快取與可控版本更新 |
| **後端 BaaS** | Firebase JS SDK（Auth / Firestore / App Check） | `^11.3.0` | Google 登入、IndexedDB 多分頁離線快取與資料庫存取 |
| **排程後端** | Node.js 24 + `firebase-admin` | `^13.1.0` | GitHub Actions 排程以管理員權限寫入公開報價與匯率 |
| **測試工具** | Vitest | `^3.0.5` | 7 支純函式領域層單元測試套件 |

### 4.3 頁面路由結構（`src/app/router.tsx`）
- `/#/`：`DashboardPage`（首頁 4 卡總覽、到期週期收支橫幅、預算進度與提醒）
- `/#/transactions`：`TransactionsPage`（快速記帳明細、月份切換與上月對比、預算進度、月報圓餅圖與支出類別月增減）
- `/#/assets`：`AssetsPage`（3 分頁：`accounts` 帳戶與手動資產、`allocation` 資產配置圖表與再平衡計算器、`trend` 淨值走勢圖）
- `/#/investments`：`InvestmentsPage`（持股績效、公式展開抽屜、交易紀錄管理）
- `/#/more`：`MorePage`（帳號資訊、功能入口、PWA 安裝與離線同步狀態、深淺色／漲跌配色、JSON/CSV 匯出、永久刪除帳號）
- `/#/categories`：`CategoriesPage`（收支分類新增、改名、調色、排序與封存）
- `/#/recurring`：`RecurringRulesPage`（週期性收支規則管理、啟用／停用、自動入帳開關）

### 4.4 自動化部署與排程工作流（`.github/workflows/`）
1. **持續整合與部署（`.github/workflows/deploy.yml`）**：
   - 觸發條件：推送至 `main` 分支或手動 `workflow_dispatch`。
   - 執行流程：Checkout → Node.js 24 → `npm ci` → `npm run typecheck && npm run test` → `actions/configure-pages@v6` 取得實際 `base_path` 注入 `VITE_BASE_PATH` → `npm run build` → 上傳 `dist` 並部署至 GitHub Pages。
2. **每日台股收盤價與匯率排程（`.github/workflows/update-prices.yml`）**：
   - 觸發條件：每週一至週五 UTC `07:30`（台灣時間 `15:30`）定時排程，並支援 `workflow_dispatch`（可選填額外追蹤代號 `symbols` 立即測試）。
   - 執行流程：於 `scripts/` 安裝 `firebase-admin` → 透過 GitHub Secret `FIREBASE_SERVICE_ACCOUNT`（相容 `FIREBASE_SERVICE_ACCOUNT_JSON`）執行 `node scripts/update-prices.mjs` → 抓取 TWSE／TPEx 官方收盤價（含近 10 日休市回查）與台銀匯率寫入 Firestore，並輸出範例標的寫入摘要。

---

## 5. 資料模型與安全性設計

### 5.1 Firestore 集合結構（核對自 `src/lib/firestore-paths.ts` 與 `firestore.rules`）

#### A. 公開唯讀集合（僅 GitHub Actions `firebase-admin` 可寫入）

| 集合路徑 | 文件 ID 規則 | 核心欄位 | 用途 |
| --- | --- | --- | --- |
| `marketPrices/{symbol}` | 正規化核心代號（如 `0052`、`2330`、`00679B`） | `symbol`, `marketSymbol`, `name`, `market`, `currency`, `close`, `closePrice`, `priceDate` (`YYYY-MM-DD`), `source` (`TWSE`/`TPEx`), `fetchedAt`, `updatedAt` | 台股上市／上櫃與 ETF 每日收盤報價 |
| `fxRates/{pair}` | 幣別對（如 `USD_TWD`、`JPY_TWD`） | `pair`, `baseCurrency`, `quoteCurrency` (`TWD`), `rate`, `rateDate`, `source`, `fetchedAt`, `updatedAt` | 台灣銀行牌告中價匯率 |

#### B. 使用者私有隔離集合（僅 `request.auth.uid == uid` 本人可存取）

| 集合路徑 | 文件 ID 規則 | 核心欄位摘要 | 用途 |
| --- | --- | --- | --- |
| `users/{uid}` | Firebase Auth UID | `displayName`, `email`, `baseCurrency` (`TWD`), `settings` (`theme`, `stockColorScheme`, `rebalanceThresholdBps`, `lastUsedAccountId`), `createdAt`, `updatedAt` | 個人設定檔 |
| `users/{uid}/accounts/{accountId}` | 自動 ID | `name`, `institution`, `type` (12 類), `currency`, `initialBalanceMinor`, `includeInNetWorth`, `horizon`, `assetClass` (9 類), `sortOrder`, `isArchived`, `note` | 多幣別帳戶與負債 |
| `users/{uid}/categories/{categoryId}` | 自動 ID | `name`, `kind` (`expense`/`income`), `icon`, `color`, `sortOrder`, `isArchived` | 收支分類管理 |
| `users/{uid}/transactions/{txId}` | 自動 ID 或週期確定性 ID `rec_{ruleId}_{yyyymmdd}` | `type` (`expense`/`income`/`transfer`/`adjust`), `amountMinor`, `currency`, `accountId`, `categoryId`/`toAccountId`, `toAmountMinor`, `feeMinor`, `date`, `monthKey`, `note`, `tags` (≤10) | 記帳交易明細 |
| `users/{uid}/budgets/{budgetId}` | `YYYYMM`（6 位數）或 `'default'` | `budgetKey`, `monthKey` (`YYYY-MM` 或 `null`), `currency` (`TWD`), `totalBudgetMinor`, `categoryBudgets` (Map ≤100 項) | 每月收支預算與預設模板 |
| `users/{uid}/recurringRules/{ruleId}` | 自動 ID | `title`, `type`, `amountMinor`, `currency`, `categoryId`, `accountId`, `frequency` (`monthly`/`weekly`), `dayOfMonth`/`dayOfWeek`, `startDate`, `endDate`, `isActive`, `lastGeneratedDate`, `note` | 週期性固定收支規則 |
| `users/{uid}/trades/{tradeId}` | 自動 ID | `type` (`buy`/`sell`/`cashDividend`/`stockDividend`/`split`), `accountId`, `symbol`, `symbolName`, `tradeDate`, `currency`, `quantity`, `unitPrice`, `grossAmountMinor`, `feeMinor`, `taxMinor`, `netCashflowMinor`, `splitRatio`, `note` | 投資交易與配息／分割紀錄 |
| `users/{uid}/assets/{assetId}` | 自動 ID | `name`, `assetClass`, `currency`, `valuationMinor`, `valuationDate`, `includeInNetWorth`, `horizon`, `isArchived`, `note` | 手動估值資產 |
| `users/{uid}/allocationTargets/default` | 固定 `'default'` | `items` (1～15 類), `totalBps` (必須 `== 10000`), `rebalanceThresholdBps` (50～5000) | 資產配置目標 |
| `users/{uid}/snapshots/{yyyymmdd}` | 8 位數日期 `YYYYMMDD` | `dateKey`, `date`, `netWorthTwd`, `totalAssetsTwd`, `totalLiabilitiesTwd`, `byAssetClassTwd`, `fxRateDate`, `marketPriceDate` | 每日淨資產快照 |

### 5.2 Firestore Security Rules 與索引設計
- **嚴格權限隔離（`firestore.rules`）**：
  - 根節點採白名單制，預設 `match /{document=**} { allow read, write: if false; }` 拒絕一切未宣告路徑。
  - 私有資料全部強制 `isOwner(uid)`（`request.auth != null && request.auth.uid == uid`），跨帳號完全無法讀寫。
  - `marketPrices` 與 `fxRates` 僅開放已登入使用者唯讀（`allow read: if isSignedIn(); allow write: if false;`），防止前端竄改市場報價。
  - 針對每個集合實作**伺服器端欄位與不變量驗證**：
    - `transactions`：`amountMinor` 須為整數、`date[0:7] == monthKey`、轉帳不可自轉（`toAccountId != accountId`）、`tags` 最多 10 個。
    - `allocationTargets/default`：強制 `data.totalBps == 10000`。
    - `snapshots/{yyyymmdd}`：強制 `data.netWorthTwd == (data.totalAssetsTwd - data.totalLiabilitiesTwd)` 且日期鍵一致。
    - `budgets/{budgetId}`：限定 ID 為 `'default'` 或 6 位數 `YYYYMM`，`totalBudgetMinor` 為非負整數，`categoryBudgets` 最多 100 項。
    - `recurringRules/{ruleId}`：強制 `monthly` 與 `dayOfMonth (1..31)`、`weekly` 與 `dayOfWeek (0..6)` 互斥，且 `endDate == null || endDate >= startDate`。
    - 所有文件強制檢查 `createdAt` 建立後不可竄改（`data.createdAt == resource.data.createdAt`）。
- **複合索引（`firestore.indexes.json`）**：預先定義 12 組複合索引，涵蓋 `transactions`（依月份／類別／帳戶／類型排序）、`trades`（依標的／帳戶／交易日排序）、`accounts`、`categories` 與 `assets` 之封存與排序查詢。

### 5.3 隱私保護與安全機制
- **零廣告與零追蹤**：不嵌入任何第三方廣告聯播網或行為追蹤腳本。
- **選配 Firebase App Check**：`src/lib/firebase.ts` 支援透過環境變數 `VITE_RECAPTCHA_SITE_KEY` 啟用 reCAPTCHA v3 App Check，防止未授權腳本濫用 API。
- **資料可攜與被遺忘權**：隨時可匯出完整 JSON／CSV，或透過 Google 重新驗證後一鍵徹底清除帳號與所有雲端資料。

---

## 6. 非功能需求與系統限制

### 6.1 RWD 行動優先體驗與無障礙設計
- 版面寬度上限 `max-w-2xl` 置中呈現，底部常駐 5 分頁導覽列（支援 `env(safe-area-inset-bottom)` 適配 iPhone 底部手勢條），頂部 Header 適配 `env(safe-area-inset-top)`。
- 全部表單抽屜採 Radix UI `ModalSheet`：手機端為底部滑出抽屜（`rounded-t-3xl`），桌面端為置中對話視窗，內建焦點管理與鍵盤 ESC 關閉支援。
- 全部金額與百分比欄位套用 `tabular-nums` 等寬數字排版，確保直欄對齊不跳動。

### 6.2 PWA 離線能力與子路徑相容性
- **靜態資源快取**：Workbox 預快取所有 `.js`、`.css`、`.html`、`.png`、`.svg`、`.woff2`，並自動清除過期快取（`cleanupOutdatedCaches: true`），排除 Firebase 保留路徑 `/__/`。
- **資料離線持久化**：Firestore 啟用 `persistentLocalCache` 搭配 `persistentMultipleTabManager`，支援斷網離線檢視與離線記帳，多分頁開啟不會發生快取鎖死衝突。
- **子路徑自適應**：`vite.config.ts` 支援 `VITE_BASE_PATH` 自動正規化並與 `HashRouter`（`#/`）搭配，確保 GitHub Pages 專案子路徑（如 `/my---finance/`）下的 Service Worker Scope、Manifest `start_url` 與 4 組 PNG 圖示（192、512、maskable 512、180 Apple Touch Icon）皆可正常運作與安裝。
- **安全版本更新**：採 `registerType: 'prompt'`，每小時及頁面回到前景時檢查新版本，透過「立即更新」按鈕由使用者主動觸發重載，避免記帳輸入到一半遺失資料。

### 6.3 報價過期提醒與例外處理
- **休市日與國定假日容錯**：
  - 後端排程在當日休市、週末或官方 OpenAPI 回傳空資料時，自動往回查近 10 個日曆日（TWSE `MI_INDEX`／TPEx `dailyQuotes`）取得最近有效開盤日之真實收盤價與真實 `priceDate`，絕不用休市日期冒充或覆蓋既有較新報價。
  - 前端 `countTradingDaysAfter`（`src/lib/date.ts`）計算經過交易日時自動排除週六、週日與台灣固定國定假日（`01-01`、`02-28`、`04-04`、`04-05`、`05-01`、`10-10`、`12-25`），避免週五休市或週末誤報異常。
- **優雅降級顯示**：
  - 只要資料庫存有該標的有效收盤價，即正常計算市值與損益並明確標示「資料日期：YYYY-MM-DD」；若超過 1 個預估交易日未更新（如遇農曆春節等連續假期），顯示中性提示「最新可用收盤價：YYYY-MM-DD」。
  - 查無報價或外幣缺少匯率時，所有數值欄位安全回傳 `null` 或 `—`，搭配友善引導文案，確保畫面絕不出現 `NaN`、`Infinity` 或版面崩潰。

### 6.4 已知系統限制與邊界
1. **盤後收盤價而非盤中即時報價**：為維持完全免費無 API Key 限制，報價採用 TWSE／TPEx 官方收盤資料（週一至週五 15:30 同步），不提供盤中即時跳動行情。
2. **美股／海外股自動報價範圍**：現行免費排程腳本涵蓋 TWSE 上市、TPEx 上櫃所有台股／ETF 與台灣銀行 6 種主要外幣匯率；美股等海外標的目前支援交易紀錄與外幣換算，但尚未串接免費美股自動收盤價來源。
3. **農曆彈性連假**：前端固定國定假日清單涵蓋陽曆固定假日；農曆春節、端午、中秋等變動日期連假超過 1 個工作日未開盤時，前端將以中性「最新可用收盤價：YYYY-MM-DD」提示，不影響任何帳面計算。
4. **Firebase Spark 免費額度**：本系統為個人使用設計（每日僅寫入數十筆追蹤標的報價，並於同日同價時自動略過寫入），遠低於 Spark 方案每日 50,000 次讀取／20,000 次寫入免費上限。
