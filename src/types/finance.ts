/**
 * WealthNote 核心型別定義（純 TypeScript，零 Firebase/React 依賴）
 *
 * 設計慣例：
 * 1. 所有金額一律以「整數最小單位」（MinorUnit）儲存：
 *    - TWD / JPY：1 元（exponent = 0）
 *    - USD / EUR / HKD / GBP / CNY：1 分（exponent = 2，例如 12.34 USD 存為 1234）
 * 2. 比例與配置權重以「基點」（BasisPoints，整數）儲存，100% = 10000 bps，5% = 500 bps，避免浮點誤差。
 * 3. Firestore 端使用 serverTimestamp() 儲存 Timestamp；於 services/ converter 層轉為 EpochMs（毫秒整數）。
 */

// =============================================================================
// 1. 語意化基礎型別與常數
// =============================================================================

/** 整數最小金額單位（TWD = 元、USD = 分） */
export type MinorUnit = number;

/** 整數基點（10000 = 100.00%，100 = 1.00%，1 = 0.01%） */
export type BasisPoints = number;

/** Unix Epoch 毫秒數 */
export type EpochMs = number;

/** ISO 日期字串：YYYY-MM-DD（台灣時區 Asia/Taipei 交易/記帳日） */
export type IsoDateString = `${number}-${number}-${number}` | string;

/** 月份索引鍵：YYYY-MM（供月報查詢與複合索引） */
export type MonthKey = `${number}-${number}` | string;

/** 快照文件 ID：YYYYMMDD */
export type SnapshotDateKey = string;

/** 預算文件 ID：YYYYMM（或 'default' 作為每月預設模板） */
export type BudgetKey = string;

export type CurrencyCode = 'TWD' | 'USD' | 'JPY' | 'EUR' | 'HKD' | 'GBP' | 'CNY';

export const CURRENCY_MINOR_UNIT_EXPONENT: Record<CurrencyCode, number> = {
  TWD: 0,
  JPY: 0,
  USD: 2,
  EUR: 2,
  HKD: 2,
  GBP: 2,
  CNY: 2,
} as const;

export interface Timestamps {
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

// =============================================================================
// 2. 使用者設定：users/{uid}
// =============================================================================

export type ThemeMode = 'system' | 'light' | 'dark';

/** tw: 台股紅漲綠跌 / 收入紅支出綠；us: 國際綠漲紅跌 */
export type StockColorScheme = 'tw' | 'us';

export interface UserSettings {
  theme: ThemeMode;
  stockColorScheme: StockColorScheme;
  /** 資產配置偏離提醒門檻（預設 500 bps = 5 個百分點） */
  rebalanceThresholdBps: BasisPoints;
  /** 上次記帳使用的帳戶 ID，供快速記帳預選 */
  lastUsedAccountId: string | null;
}

export interface UserProfile extends Timestamps {
  uid: string;
  displayName: string;
  email?: string | null;
  baseCurrency: 'TWD';
  settings: UserSettings;
}

// =============================================================================
// 3. 帳戶管理（F3）：users/{uid}/accounts/{accountId}
// =============================================================================

export type AccountType =
  | 'cash'
  | 'checking'
  | 'savings'
  | 'fixed_deposit'
  | 'foreign_currency'
  | 'stock'
  | 'etf'
  | 'fund'
  | 'credit_card'
  | 'loan'
  | 'other_asset'
  | 'other_liability';

export type AssetHorizon = 'short' | 'medium' | 'long';

/** 資產配置分類（用於 F2 資產小計與 F4 再平衡計算） */
export type AssetClass =
  | 'cash'
  | 'tw_equity'
  | 'us_equity'
  | 'bond'
  | 'etf'
  | 'fund'
  | 'fx'
  | 'real_estate'
  | 'other';

export const LIABILITY_ACCOUNT_TYPES: ReadonlySet<AccountType> = new Set([
  'credit_card',
  'loan',
  'other_liability',
]);

export interface Account extends Timestamps {
  id: string;
  name: string;
  institution?: string | null;
  type: AccountType;
  currency: CurrencyCode;
  /** 期初餘額（負債帳戶可為負數，或依類型統一以有號整數表達淨權益影響） */
  initialBalanceMinor: MinorUnit;
  includeInNetWorth: boolean;
  horizon: AssetHorizon;
  assetClass: AssetClass;
  sortOrder: number;
  isArchived: boolean;
  note?: string | null;
}

/** 帳戶即時餘額計算結果（由期初餘額 + 相關交易衍生） */
export interface AccountBalanceSummary {
  account: Account;
  /** 帳戶原幣餘額（整數最小單位） */
  balanceMinor: MinorUnit;
  /** 換算為基準幣別 TWD 的餘額（整數元） */
  balanceTwd: MinorUnit;
  /** 若為外幣帳戶，標示使用的匯率日期 */
  fxRateDate?: IsoDateString | null;
  fxRateUsed?: number | null;
}

// =============================================================================
// 4. 分類管理（F1）：users/{uid}/categories/{categoryId}
// =============================================================================

export type CategoryKind = 'expense' | 'income';

export interface Category extends Timestamps {
  id: string;
  name: string;
  kind: CategoryKind;
  icon?: string | null;
  color?: string | null;
  sortOrder: number;
  /** 已使用分類不可刪除，須改設 isArchived = true */
  isArchived: boolean;
}

// =============================================================================
// 5. 記帳交易（F1）：users/{uid}/transactions/{txId}
// =============================================================================

export type TransactionType = 'expense' | 'income' | 'transfer' | 'adjust';

interface TransactionBase extends Timestamps {
  id: string;
  type: TransactionType;
  currency: CurrencyCode;
  accountId: string;
  date: IsoDateString;
  monthKey: MonthKey;
  note?: string | null;
  tags?: string[];
}

export interface ExpenseTransaction extends TransactionBase {
  type: 'expense';
  /** 支出金額（正整數，計算餘額時扣除） */
  amountMinor: MinorUnit;
  categoryId: string;
}

export interface IncomeTransaction extends TransactionBase {
  type: 'income';
  /** 收入金額（正整數，計算餘額時加上） */
  amountMinor: MinorUnit;
  categoryId: string;
}

export interface TransferTransaction extends TransactionBase {
  type: 'transfer';
  /** 轉出金額（正整數，以轉出帳戶幣別計） */
  amountMinor: MinorUnit;
  toAccountId: string;
  /** 跨幣別轉帳時的轉入金額（以轉入帳戶幣別計）；同幣別可省略 */
  toAmountMinor?: MinorUnit | null;
  /** 轉帳手續費（選填，由轉出帳戶扣除） */
  feeMinor?: MinorUnit | null;
}

export interface AdjustTransaction extends TransactionBase {
  type: 'adjust';
  /** 有號差額（正數代表調增餘額、負數代表調減餘額，不計入月收支） */
  amountMinor: MinorUnit;
}

export type Transaction =
  | ExpenseTransaction
  | IncomeTransaction
  | TransferTransaction
  | AdjustTransaction;

// =============================================================================
// 6. 投資交易紀錄（F5）：users/{uid}/trades/{tradeId}
// =============================================================================

export type TradeType = 'buy' | 'sell' | 'cashDividend' | 'stockDividend' | 'split';

interface TradeBase extends Timestamps {
  id: string;
  type: TradeType;
  accountId: string;
  /** 證券代號（如 2330.TW、0050.TW、00878.TW） */
  symbol: string;
  symbolName?: string | null;
  tradeDate: IsoDateString;
  currency: CurrencyCode;
  /** 券商手續費（整數最小單位） */
  feeMinor: MinorUnit;
  /** 證交稅／股利匯費／補充保費等稅費（整數最小單位） */
  taxMinor: MinorUnit;
  /**
   * 對投資人的實際淨現金流（整數最小單位，供 XIRR 直接使用）：
   * - buy：負值（-(grossAmountMinor + feeMinor + taxMinor)）
   * - sell：正值（+(grossAmountMinor - feeMinor - taxMinor)）
   * - cashDividend：正值（+(grossAmountMinor - feeMinor - taxMinor)）
   * - stockDividend / split：通常為 0（或僅扣手續費的負值）
   */
  netCashflowMinor: MinorUnit;
  note?: string | null;
}

export interface BuyTrade extends TradeBase {
  type: 'buy';
  /** 成交股數（台股為正整數股，如 1000 或零股 50） */
  quantity: number;
  /** 成交單價（可含小數，如 192.55） */
  unitPrice: number;
  /** 成交價金（整數最小單位，不含手續費） */
  grossAmountMinor: MinorUnit;
}

export interface SellTrade extends TradeBase {
  type: 'sell';
  quantity: number;
  unitPrice: number;
  grossAmountMinor: MinorUnit;
}

export interface CashDividendTrade extends TradeBase {
  type: 'cashDividend';
  /** 稅前現金股利總額（整數最小單位） */
  grossAmountMinor: MinorUnit;
}

export interface StockDividendTrade extends TradeBase {
  type: 'stockDividend';
  /** 配發股數（正數，增加持股且攤低平均成本） */
  quantity: number;
}

export interface SplitTrade extends TradeBase {
  type: 'split';
  /**
   * 分割比例（新股數 / 舊股數）：
   * - 例如 1 拆 4（股票分割）為 4
   * - 例如 2 併 1（反分割）為 0.5
   */
  splitRatio: number;
}

export type Trade =
  | BuyTrade
  | SellTrade
  | CashDividendTrade
  | StockDividendTrade
  | SplitTrade;

// =============================================================================
// 7. 手動估值資產（F2）：users/{uid}/assets/{assetId}
// =============================================================================

export interface ManualAsset extends Timestamps {
  id: string;
  name: string;
  assetClass: AssetClass;
  currency: CurrencyCode;
  valuationMinor: MinorUnit;
  valuationDate: IsoDateString;
  includeInNetWorth: boolean;
  horizon: AssetHorizon;
  isArchived: boolean;
  note?: string | null;
}

// =============================================================================
// 8. 資產配置目標（F4）：users/{uid}/allocationTargets/default
// =============================================================================

export interface AllocationTargetItem {
  assetClass: AssetClass;
  label: string;
  /** 目標比例（基點，例如 60% = 6000） */
  targetBps: BasisPoints;
}

export interface AllocationTargetDoc extends Timestamps {
  id: 'default';
  items: AllocationTargetItem[];
  /** 總和必須為 10000（100%），否則前端與 Security Rules 皆阻擋儲存 */
  totalBps: BasisPoints;
  /** 偏離門檻（基點，預設 500 = 5 個百分點） */
  rebalanceThresholdBps: BasisPoints;
}

export interface AllocationBucketSummary {
  assetClass: AssetClass;
  label: string;
  actualValueTwd: MinorUnit;
  actualBps: BasisPoints;
  targetBps: BasisPoints;
  /** 實際比例 − 目標比例（基點；正數為超配，負數為低配） */
  driftBps: BasisPoints;
  /** 再平衡所需金額（正數＝需買入金額，負數＝需賣出金額，單位 TWD 元） */
  rebalanceDeltaTwd: MinorUnit;
  isOverThreshold: boolean;
}

export interface RebalanceSummary {
  totalAllocatedAssetsTwd: MinorUnit;
  thresholdBps: BasisPoints;
  hasAlert: boolean;
  buckets: AllocationBucketSummary[];
}

export type RebalanceSimulationMode = 'existing' | 'contribution';

/** 加碼再平衡策略：buy_only（只買不賣，優先補足低配）| full_rebalance（允許買賣以完全對齊目標） */
export type ContributionRebalanceStrategy = 'buy_only' | 'full_rebalance';

export interface RebalanceSimulationBucket extends AllocationBucketSummary {
  /** 預覽試算建議買入（正）或賣出（負）金額（TWD 整數元） */
  suggestedDeltaTwd: MinorUnit;
  /** 試算調整後該類別預估金額（TWD 整數元） */
  projectedValueTwd: MinorUnit;
  /** 試算調整後預估佔比（基點，10000 = 100%） */
  projectedBps: BasisPoints;
  /** 試算調整後預估偏離（projectedBps - targetBps） */
  projectedDriftBps: BasisPoints;
  projectedIsOverThreshold: boolean;
}

export interface RebalanceSimulationResult {
  mode: RebalanceSimulationMode;
  strategy: ContributionRebalanceStrategy;
  currentTotalTwd: MinorUnit;
  contributionTwd: MinorUnit;
  projectedTotalTwd: MinorUnit;
  totalBuyTwd: MinorUnit;
  totalSellTwd: MinorUnit;
  thresholdBps: BasisPoints;
  hasAlert: boolean;
  projectedHasAlert: boolean;
  buckets: RebalanceSimulationBucket[];
}

// =============================================================================
// 9. 每日淨值快照（F2）：users/{uid}/snapshots/{yyyymmdd}
// =============================================================================

export interface NetWorthSnapshot extends Timestamps {
  dateKey: SnapshotDateKey;
  date: IsoDateString;
  /** 淨資產 = totalAssetsTwd - totalLiabilitiesTwd */
  netWorthTwd: MinorUnit;
  totalAssetsTwd: MinorUnit;
  totalLiabilitiesTwd: MinorUnit;
  byAssetClassTwd: Partial<Record<AssetClass, MinorUnit>>;
  fxRateDate?: IsoDateString | null;
  marketPriceDate?: IsoDateString | null;
}

// =============================================================================
// 10. 公開唯讀市場報價與匯率：marketPrices/{symbol}、fxRates/{pair}
// =============================================================================

export interface MarketPriceDoc {
  symbol: string;
  name?: string;
  market: 'TWSE' | 'TPEX' | 'US';
  currency: CurrencyCode;
  /** 收盤價（可含小數） */
  closePrice: number;
  /** 收盤價所屬交易日（YYYY-MM-DD） */
  priceDate: IsoDateString;
  source: string;
  updatedAt: EpochMs;
}

export interface FxRateDoc {
  /** 貨幣對 ID，例如 USD_TWD、JPY_TWD */
  pair: string;
  baseCurrency: CurrencyCode;
  quoteCurrency: 'TWD';
  /** 1 單位 baseCurrency 等於多少 quoteCurrency（例如 32.45） */
  rate: number;
  /** 匯率基準日（YYYY-MM-DD） */
  rateDate: IsoDateString;
  source: string;
  updatedAt: EpochMs;
}

export type QuoteFreshnessStatus = 'fresh' | 'stale' | 'missing';

// =============================================================================
// 11. 投資績效計算輸出（F5 純函式模組回傳型別，可追溯公式）
// =============================================================================

/** 供 UI 點擊任意數字展開的公式說明與資料來源 */
export interface FormulaBreakdown {
  title: string;
  formula: string;
  /** 實際代入當前數值後的算式（確保 100% 可追溯） */
  substituted?: string;
  inputs: Array<{ label: string; value: string }>;
  asOfDate?: IsoDateString | null;
}

export interface XirrCashFlow {
  date: IsoDateString;
  /** 投資人視角現金流：投入為負、領回／配息／期末市值為正 */
  amountMinor: MinorUnit;
  /** 現金流來源說明（如：買進、賣出、現金股利、期末市值估值） */
  label?: string;
}

export interface RealizedGainEvent {
  tradeId: string;
  tradeDate: IsoDateString;
  symbol: string;
  quantitySold: number;
  grossAmountMinor: MinorUnit;
  feeMinor: MinorUnit;
  taxMinor: MinorUnit;
  avgCostPerShareAtSale: number;
  proceedsNetMinor: MinorUnit;
  costBasisMinor: MinorUnit;
  realizedPnlMinor: MinorUnit;
}

export interface PositionCostBreakdown {
  buyGrossMinor: MinorUnit;
  buyFeeMinor: MinorUnit;
  buyTaxMinor: MinorUnit;
  /** 累計投入總成本（含買進手續費、稅費及配股額外費用） */
  totalBuyCostMinor: MinorUnit;
  sellGrossMinor: MinorUnit;
  sellFeeMinor: MinorUnit;
  sellTaxMinor: MinorUnit;
  /** 累計賣出淨實收（成交價金 − 手續費 − 證交稅） */
  totalSellNetMinor: MinorUnit;
  /** 累計已賣出結轉之平均成本 */
  soldCostBasisMinor: MinorUnit;
  dividendGrossMinor: MinorUnit;
  dividendFeeMinor: MinorUnit;
  dividendTaxMinor: MinorUnit;
  stockDividendShares: number;
  tradeCount: number;
}

export type PositionFormulaKey =
  | 'unrealizedPnl'
  | 'realizedPnl'
  | 'cashDividends'
  | 'totalReturn'
  | 'xirr'
  | 'avgCost'
  | 'marketValue';

export interface PositionSummary {
  symbol: string;
  symbolName: string;
  currency: CurrencyCode;
  /** 目前持有股數 */
  quantity: number;
  /** 平均每股成本（含買進手續費） */
  avgCostPerShare: number;
  /** 持有部位總成本（整數最小單位） */
  totalCostMinor: MinorUnit;
  /** 最新報價資訊 */
  marketPrice: number | null;
  priceDate: IsoDateString | null;
  marketSource: string | null;
  quoteFreshness: QuoteFreshnessStatus;
  /** 最新市值（整數最小單位；無報價時為 null） */
  marketValueMinor: MinorUnit | null;
  /** 未實現損益（marketValueMinor - totalCostMinor） */
  unrealizedPnlMinor: MinorUnit | null;
  /** 已實現損益累計 */
  realizedPnlMinor: MinorUnit;
  /** 累計淨現金股利 */
  cashDividendsMinor: MinorUnit;
  /** 總報酬金額（未實現 + 已實現 + 現金股利） */
  totalReturnMinor: MinorUnit | null;
  /** 總報酬率（小數，例如 0.1234 代表 12.34%；無成本時為 null） */
  totalReturnRate: number | null;
  /** 資金加權年化報酬率 XIRR（小數；無法收斂或不足兩筆正負現金流時為 null） */
  xirr: number | null;
  /** 含手續費與證交稅之完整成本明細 */
  costBreakdown: PositionCostBreakdown;
  /** 逐筆賣出之已實現損益結算明細 */
  realizedEvents: RealizedGainEvent[];
  /** 用於求解 XIRR 的完整現金流時間序列（含期末估值） */
  xirrCashFlows: XirrCashFlow[];
  /** 可展開檢視的計算公式明細 */
  formulas: Record<PositionFormulaKey, FormulaBreakdown>;
}

export interface PortfolioMetrics {
  asOfDate: IsoDateString;
  currency: 'TWD';
  totalCostTwd: MinorUnit;
  totalMarketValueTwd: MinorUnit;
  unrealizedPnlTwd: MinorUnit;
  realizedPnlTwd: MinorUnit;
  cashDividendsTwd: MinorUnit;
  totalReturnTwd: MinorUnit;
  totalReturnRate: number | null;
  xirr: number | null;
  positions: PositionSummary[];
  hasStaleQuotes: boolean;
}

// =============================================================================
// 12. 上月對比（Month-over-Month Comparison）
// =============================================================================

export interface MetricMomComparison {
  currentMinor: MinorUnit;
  previousMinor: MinorUnit;
  /** currentMinor - previousMinor */
  deltaMinor: MinorUnit;
  /**
   * 增減比例（小數，例如 0.15 代表 +15%）。
   * 當 previousMinor === 0 時為 null，避免產生 Infinity / NaN 或誤報 0%。
   */
  deltaRate: number | null;
}

export interface CategoryExpenseMomItem {
  categoryId: string;
  currentMinor: MinorUnit;
  previousMinor: MinorUnit;
  deltaMinor: MinorUnit;
  /** 當 previousMinor === 0 時為 null（代表上月無此類別支出） */
  deltaRate: number | null;
  currentCount: number;
  previousCount: number;
}

export interface MonthlyCashflowComparison {
  currentMonthKey: MonthKey;
  previousMonthKey: MonthKey;
  /** 上月是否至少有任一筆收入或支出（排除轉帳／調整） */
  hasPreviousMonthData: boolean;
  income: MetricMomComparison;
  expense: MetricMomComparison;
  netCashflow: MetricMomComparison;
  /** 支出類別月增減明細（依本月金額高→低，再依絕對變動額高→低排序） */
  expenseCategoryChanges: CategoryExpenseMomItem[];
}

// =============================================================================
// 13. 收支預算（Budget Progress）：users/{uid}/budgets/{yyyymm}
// =============================================================================

export interface MonthlyBudgetDoc extends Timestamps {
  /** 文件 ID：YYYYMM 或 'default' */
  id: BudgetKey;
  budgetKey: BudgetKey;
  /** 對應月份 YYYY-MM；預設模板（default）為 null */
  monthKey: MonthKey | null;
  currency: 'TWD';
  /** 每月總預算（TWD 整數元；0 代表尚未設定總預算上限） */
  totalBudgetMinor: MinorUnit;
  /** 各支出分類預算上限（key = categoryId, value = TWD 正整數元） */
  categoryBudgets: Record<string, MinorUnit>;
}

/** 預算使用狀態：normal (<80%) | warning (80%~<100%) | exceeded (>=100%) | unset (未設上限) */
export type BudgetStatus = 'normal' | 'warning' | 'exceeded' | 'unset';

export interface BudgetProgressItem {
  /** 'total' 代表月總預算，其餘為 categoryId */
  key: string;
  limitMinor: MinorUnit;
  spentMinor: MinorUnit;
  /** limitMinor - spentMinor（負數代表超支金額） */
  remainingMinor: MinorUnit;
  /** 使用百分比（基點，8000 = 80.0%，10000 = 100.0%，超過 100% 如實反映） */
  usageBps: BasisPoints;
  status: BudgetStatus;
}

export interface MonthlyBudgetProgress {
  monthKey: MonthKey;
  /** 預算來源：month（當月專屬）、default（套用預設模板）、none（尚未設定） */
  source: 'month' | 'default' | 'none';
  hasAnyBudget: boolean;
  total: BudgetProgressItem;
  categories: BudgetProgressItem[];
  warningCategoryIds: string[];
  exceededCategoryIds: string[];
}

// =============================================================================
// 14. 週期性收支規則（Recurring Transactions）：users/{uid}/recurringRules/{ruleId}
// =============================================================================

export type RecurringFrequency = 'monthly' | 'weekly';

/** 星期幾：0 = 週日, 1 = 週一, ..., 6 = 週六 */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface RecurringRule extends Timestamps {
  id: string;
  title: string;
  type: 'expense' | 'income';
  /** 金額（整數最小單位，依所屬帳戶幣別） */
  amountMinor: MinorUnit;
  currency: CurrencyCode;
  categoryId: string;
  accountId: string;
  frequency: RecurringFrequency;
  /** 每月扣款／入帳日（1~31；frequency === 'monthly' 時必填） */
  dayOfMonth: number | null;
  /** 每週扣款／入帳星期（0~6；frequency === 'weekly' 時必填） */
  dayOfWeek: Weekday | null;
  /** 規則起始日（YYYY-MM-DD，含當日） */
  startDate: IsoDateString;
  /** 規則結束日（YYYY-MM-DD，含當日；null 表示持續執行） */
  endDate: IsoDateString | null;
  isActive: boolean;
  /** 上次已產生入帳的期別日期（YYYY-MM-DD；null 表示尚未產生） */
  lastGeneratedDate: IsoDateString | null;
  note?: string | null;
}

export interface DueRecurringOccurrence {
  rule: RecurringRule;
  /** 應入帳日期 YYYY-MM-DD */
  dueDate: IsoDateString;
  /** 確定性交易文件 ID（rec_{ruleId}_{yyyymmdd}），確保冪等防重複 */
  deterministicTxId: string;
}

export interface DueRecurringSummary {
  asOfDate: IsoDateString;
  items: DueRecurringOccurrence[];
  totalCount: number;
  ruleCount: number;
}
