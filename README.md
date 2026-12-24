# WealthNote｜個人資產與財務管理系統（PWA）

免費、無廣告、隱私優先、手機單手好操作的個人財務 Web App（PWA）。以 **10 秒快速記帳** 為入口，以 **資產配置再平衡** 與 **可追溯的真實投資績效（平均成本法 + XIRR）** 為核心。

---

## 核心功能（MVP v1.0）

- **F1 快速記帳與月報**：常駐右下角「＋」按鈕，≤ 3 次點擊完成記帳（必填僅金額與類別，日期預設今日、帳戶自動記住上次使用，備註與標籤預設收合）；支援支出／收入／轉帳／餘額調整、月份切換、多重篩選、ECharts 類別佔比圓餅圖與 Firestore 離線快取自動同步。
- **F2 資產總覽與淨值走勢**：`淨資產 = 資產總額 − 負債總額`（基準幣別 TWD，外幣自動依匯率換算並標示匯率日期），支援無報價手動估值資產，每日首次開啟自動寫入快照並繪製 `1 個月 / 6 個月 / 1 年 / 全部` 淨值走勢圖。
- **F3 帳戶管理**：支援現金、活存、定存、外幣、證券、ETF、基金、信用卡、貸款等 12 種類型、多幣別、資金期間（短/中/長期）、是否計入淨資產與封存；餘額由期初＋交易即時計算，並提供「餘額調整」保留對帳軌跡。
- **F4 資產配置與再平衡**：目標比例總和必須為 `100%`（以基點 `10000 bps` 檢核，前端與 Firestore Security Rules 雙重阻擋）；計算實際比例、偏離百分點與再平衡買賣金額，超過門檻（預設 `5%`）自動於首頁提醒（不推薦任何標的）。
- **F5 台股與 ETF 投資績效**：支援 `buy`、`sell`、`cashDividend`、`stockDividend`、`split`（含手續費與證交稅試算）；以純函式實作平均成本法與資金加權年化報酬率（XIRR），點擊任一數字可展開計算公式與報價日期，報價超過 1 個交易日未更新自動顯示「價格可能過期」。
- **資料自主權與隱私**：零廣告、零第三方追蹤、深淺色與台股紅漲綠跌切換、一鍵匯出完整 JSON 備份與 Excel 相容 UTF-8 BOM CSV、一鍵重新驗證並永久刪除帳號與全部雲端資料。

---

## 技術架構

- **前端**：React 19 + TypeScript + Vite + Tailwind CSS v4 + Radix UI + Apache ECharts + TanStack Query + `vite-plugin-pwa` + HashRouter（`#/`，相容 GitHub Pages）
- **後端與資料庫**：Firebase Authentication（僅 Google 登入）+ Cloud Firestore（離線快取 `persistentLocalCache`）+ Firebase App Check（選填）
- **自動化報價排程**：GitHub Actions + Node.js 22 + `firebase-admin`（週一至週五台灣時間 14:30 自動抓取 TWSE/TPEX 官方收盤價與台灣銀行匯率寫入 Firestore，完全維持 Firebase 免費 Spark 方案）
- **金額精度**：所有金額皆以**整數最小單位**儲存（TWD = 元、USD = 分），比例權重以整數基點（`bps`）儲存。

---

## 本機開發與測試

### 1. 設定環境變數
複製 `.env.example` 為 `.env.local` 並填入你的 Firebase Web App 設定：

```powershell
Copy-Item .env.example .env.local
```

### 2. 安裝與常用指令
（若 Windows PowerShell 限制 `npm.ps1`，改用 `npm.cmd` 即可）

```powershell
npm install
npm run dev        # 啟動本機開發伺服器
npm run typecheck  # TypeScript 嚴格型別檢查（tsc -b --noEmit）
npm run test       # 執行純函式領域層單元測試（Vitest，含 XIRR / 平均成本 / 配股 / 分割）
npm run build      # 生產建置並產出 PWA Service Worker
```

### 3. 本機測試台股報價與台銀匯率抓取（不需金鑰）
```powershell
node scripts/sync-market-data.mjs --dry-run
```

---

## Firebase 與 GitHub 部署步驟

### 1. Firebase Console 設定
1. 建立專案並啟用 **Authentication → Google 登入**（將 `localhost` 與你的 `*.github.io` 加入授權網域）。
2. 建立 **Cloud Firestore**（建議區域 `asia-east1`）。
3. 部署安全規則與複合索引：
   ```powershell
   firebase deploy --only firestore:rules,firestore:indexes
   ```

### 2. GitHub Repository 設定（自動化部署＋每日報價排程）
前往 GitHub Repo → **Settings → Secrets and variables → Actions**：

- **Secrets** 新增：
  - `FIREBASE_SERVICE_ACCOUNT_JSON`：Firebase 專案設定 → 服務帳戶產生的 JSON 私密金鑰全文（供每日收盤價排程寫入 `marketPrices` 與 `fxRates`）。
- **Variables** 新增（供 GitHub Pages 自動建置）：
  - `VITE_FIREBASE_API_KEY`
  - `VITE_FIREBASE_AUTH_DOMAIN`
  - `VITE_FIREBASE_PROJECT_ID`
  - `VITE_FIREBASE_STORAGE_BUCKET`
  - `VITE_FIREBASE_MESSAGING_SENDER_ID`
  - `VITE_FIREBASE_APP_ID`
  - `VITE_RECAPTCHA_SITE_KEY`（選填，啟用 App Check 時填入）

接著至 **Settings → Pages → Source** 選擇 **GitHub Actions**，推送程式碼到 `main` 分支即可自動測試、建置並上線！
