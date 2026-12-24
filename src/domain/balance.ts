import { convertToTwd } from '@/domain/money';
import type {
  Account,
  AccountBalanceSummary,
  AssetClass,
  FxRateDoc,
  IsoDateString,
  ManualAsset,
  MinorUnit,
  MonthKey,
  Transaction,
} from '@/types/finance';

/**
 * F3 帳戶餘額計算（純整數運算）：
 * 餘額 = 期初餘額 + 該帳戶所有交易影響
 * - income：+ amountMinor
 * - expense：- amountMinor
 * - adjust：+ amountMinor（有號調整值）
 * - transfer：轉出帳戶扣 (amountMinor + feeMinor)，轉入帳戶加 (toAmountMinor ?? amountMinor)
 */
export function calculateAccountBalanceMinor(
  account: Pick<Account, 'id' | 'initialBalanceMinor'>,
  transactions: readonly Transaction[],
): MinorUnit {
  let balance = account.initialBalanceMinor;

  for (const tx of transactions) {
    switch (tx.type) {
      case 'income':
        if (tx.accountId === account.id) {
          balance += tx.amountMinor;
        }
        break;
      case 'expense':
        if (tx.accountId === account.id) {
          balance -= tx.amountMinor;
        }
        break;
      case 'adjust':
        if (tx.accountId === account.id) {
          balance += tx.amountMinor;
        }
        break;
      case 'transfer':
        if (tx.accountId === account.id) {
          balance -= tx.amountMinor + (tx.feeMinor ?? 0);
        }
        if (tx.toAccountId === account.id) {
          balance += tx.toAmountMinor ?? tx.amountMinor;
        }
        break;
    }
  }

  return balance;
}

export interface NetWorthCalculationInput {
  accounts: readonly Account[];
  transactions: readonly Transaction[];
  manualAssets?: readonly ManualAsset[];
  fxRates: Readonly<Record<string, FxRateDoc>>;
  /**
   * 選填：若證券帳戶有對應投資部位市值（TWD 元），可依 accountId 額外加計。
   * 交割現金餘額由帳戶本身計算，證券市值由 trades + marketPrices 計算，避免重複計入。
   */
  investmentMarketValueByAccountTwd?: Readonly<Record<string, MinorUnit>>;
}

export interface NetWorthSummary {
  netWorthTwd: MinorUnit;
  totalAssetsTwd: MinorUnit;
  totalLiabilitiesTwd: MinorUnit;
  byAssetClassTwd: Partial<Record<AssetClass, MinorUnit>>;
  accountSummaries: AccountBalanceSummary[];
  /** 若有使用到外幣匯率，取其中最舊的匯率日期作為保守提醒 */
  oldestFxRateDate: IsoDateString | null;
  missingFxCurrencies: string[];
}

function addAssetClass(
  map: Partial<Record<AssetClass, MinorUnit>>,
  assetClass: AssetClass,
  deltaTwd: MinorUnit,
): void {
  if (deltaTwd === 0) return;
  map[assetClass] = (map[assetClass] ?? 0) + deltaTwd;
}

/**
 * F2 資產總覽計算：
 * 淨資產 = 資產總額 − 負債總額（基準幣別 TWD 整數元）
 * 任一納入淨資產之帳戶若餘額 >= 0 計入資產總額，餘額 < 0（如信用卡未繳、貸款餘額）取絕對值計入負債總額。
 */
export function calculateNetWorthSummary(input: NetWorthCalculationInput): NetWorthSummary {
  const {
    accounts,
    transactions,
    manualAssets = [],
    fxRates,
    investmentMarketValueByAccountTwd = {},
  } = input;

  let totalAssetsTwd = 0;
  let totalLiabilitiesTwd = 0;
  const byAssetClassTwd: Partial<Record<AssetClass, MinorUnit>> = {};
  const accountSummaries: AccountBalanceSummary[] = [];
  const usedFxDates: IsoDateString[] = [];
  const missingFxSet = new Set<string>();

  for (const account of accounts) {
    if (account.isArchived) continue;

    const balanceMinor = calculateAccountBalanceMinor(account, transactions);
    const converted = convertToTwd(balanceMinor, account.currency, fxRates);
    const holdingsTwd = investmentMarketValueByAccountTwd[account.id] ?? 0;
    const totalAccountTwd = converted.twdMinor + holdingsTwd;

    if (converted.rateDate) usedFxDates.push(converted.rateDate);
    if (converted.isMissingRate) missingFxSet.add(account.currency);

    accountSummaries.push({
      account,
      balanceMinor,
      balanceTwd: totalAccountTwd,
      fxRateDate: converted.rateDate,
      fxRateUsed: converted.rateUsed,
    });

    if (!account.includeInNetWorth) continue;

    if (totalAccountTwd >= 0) {
      totalAssetsTwd += totalAccountTwd;
      addAssetClass(byAssetClassTwd, account.assetClass, totalAccountTwd);
    } else {
      totalLiabilitiesTwd += Math.abs(totalAccountTwd);
    }
  }

  for (const asset of manualAssets) {
    if (asset.isArchived || !asset.includeInNetWorth) continue;

    const converted = convertToTwd(asset.valuationMinor, asset.currency, fxRates);
    if (converted.rateDate) usedFxDates.push(converted.rateDate);
    if (converted.isMissingRate) missingFxSet.add(asset.currency);

    if (converted.twdMinor >= 0) {
      totalAssetsTwd += converted.twdMinor;
      addAssetClass(byAssetClassTwd, asset.assetClass, converted.twdMinor);
    } else {
      totalLiabilitiesTwd += Math.abs(converted.twdMinor);
    }
  }

  usedFxDates.sort();

  return {
    netWorthTwd: totalAssetsTwd - totalLiabilitiesTwd,
    totalAssetsTwd,
    totalLiabilitiesTwd,
    byAssetClassTwd,
    accountSummaries,
    oldestFxRateDate: usedFxDates.length > 0 ? usedFxDates[0] : null,
    missingFxCurrencies: Array.from(missingFxSet),
  };
}

export interface CategoryBreakdownItem {
  categoryId: string;
  amountTwd: MinorUnit;
  /** 佔該類型（總支出或總收入）比例（基點，10000 = 100%） */
  shareBps: number;
  count: number;
}

export interface MonthlyCashflowSummary {
  monthKey: MonthKey;
  incomeTwd: MinorUnit;
  expenseTwd: MinorUnit;
  netCashflowTwd: MinorUnit;
  expenseByCategory: CategoryBreakdownItem[];
  incomeByCategory: CategoryBreakdownItem[];
}

/**
 * F1 月收支與類別佔比排行：
 * 嚴格排除 transfer（轉帳）與 adjust（餘額調整），僅統計 expense 與 income。
 */
export function calculateMonthlyCashflow(
  transactions: readonly Transaction[],
  monthKey: MonthKey,
  fxRates: Readonly<Record<string, FxRateDoc>>,
): MonthlyCashflowSummary {
  let incomeTwd = 0;
  let expenseTwd = 0;

  const expenseMap = new Map<string, { amountTwd: MinorUnit; count: number }>();
  const incomeMap = new Map<string, { amountTwd: MinorUnit; count: number }>();

  for (const tx of transactions) {
    if (tx.monthKey !== monthKey) continue;
    if (tx.type !== 'expense' && tx.type !== 'income') continue;

    const { twdMinor } = convertToTwd(tx.amountMinor, tx.currency, fxRates);

    if (tx.type === 'expense') {
      expenseTwd += twdMinor;
      const cur = expenseMap.get(tx.categoryId) ?? { amountTwd: 0, count: 0 };
      cur.amountTwd += twdMinor;
      cur.count += 1;
      expenseMap.set(tx.categoryId, cur);
    } else {
      incomeTwd += twdMinor;
      const cur = incomeMap.get(tx.categoryId) ?? { amountTwd: 0, count: 0 };
      cur.amountTwd += twdMinor;
      cur.count += 1;
      incomeMap.set(tx.categoryId, cur);
    }
  }

  const buildRank = (
    source: Map<string, { amountTwd: MinorUnit; count: number }>,
    total: MinorUnit,
  ): CategoryBreakdownItem[] =>
    Array.from(source.entries())
      .map(([categoryId, stats]) => ({
        categoryId,
        amountTwd: stats.amountTwd,
        shareBps: total > 0 ? Math.round((stats.amountTwd / total) * 10000) : 0,
        count: stats.count,
      }))
      .sort((a, b) => b.amountTwd - a.amountTwd || a.categoryId.localeCompare(b.categoryId));

  return {
    monthKey,
    incomeTwd,
    expenseTwd,
    netCashflowTwd: incomeTwd - expenseTwd,
    expenseByCategory: buildRank(expenseMap, expenseTwd),
    incomeByCategory: buildRank(incomeMap, incomeTwd),
  };
}
