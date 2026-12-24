import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { calculateRebalanceSummary } from '@/domain/allocation';
import {
  calculateMonthlyCashflow,
  calculateNetWorthSummary,
} from '@/domain/balance';
import {
  formatBpsPercent,
  formatMinorCurrency,
  formatRatePercent,
} from '@/domain/money';
import {
  calculateInvestmentMarketValueByAccountTwd,
  calculatePortfolioMetrics,
} from '@/domain/portfolio';
import { getTodayIsoDate, toMonthKey } from '@/lib/date';
import { useAccounts, useAllTransactions } from '@/services/accounts.service';
import { useAllocationTarget } from '@/services/allocation.service';
import { useManualAssets } from '@/services/assets.service';
import { useCategories } from '@/services/categories.service';
import { useFxRates, useMarketPrices } from '@/services/market.service';
import {
  calculateNetWorthMomDelta,
  useAutoDailySnapshot,
  useSnapshots,
} from '@/services/snapshots.service';
import { useTrades } from '@/services/trades.service';
import { useMonthTransactions } from '@/services/transactions.service';

export function DashboardPage() {
  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const currentMonthKey = useMemo(() => toMonthKey(todayIso), [todayIso]);

  const { data: accounts = [], isLoading: accLoading } = useAccounts();
  const { data: allTransactions = [], isLoading: allTxLoading } = useAllTransactions();
  const { data: monthTransactions = [] } = useMonthTransactions(currentMonthKey);
  const { data: manualAssets = [], isLoading: manualLoading } = useManualAssets();
  const { data: trades = [], isLoading: tradesLoading } = useTrades();
  const { data: categories = [] } = useCategories();
  const { data: fxRates = {}, isLoading: fxLoading } = useFxRates();
  const { data: marketPrices = {}, isLoading: marketLoading } = useMarketPrices();
  const { data: snapshots = [] } = useSnapshots();
  const { data: allocationTarget } = useAllocationTarget();

  const investmentValuations = useMemo(() => {
    try {
      return calculateInvestmentMarketValueByAccountTwd(
        trades,
        marketPrices,
        fxRates,
        todayIso,
      );
    } catch {
      return { marketValueByAccountTwd: {}, oldestMarketPriceDate: null };
    }
  }, [fxRates, marketPrices, todayIso, trades]);

  const hasStaleQuotes = useMemo(() => {
    if (trades.length === 0) return false;
    try {
      return calculatePortfolioMetrics(trades, marketPrices, fxRates, todayIso)
        .hasStaleQuotes;
    } catch {
      return false;
    }
  }, [fxRates, marketPrices, todayIso, trades]);

  const netWorth = useMemo(
    () =>
      calculateNetWorthSummary({
        accounts,
        transactions: allTransactions,
        manualAssets,
        fxRates,
        investmentMarketValueByAccountTwd:
          investmentValuations.marketValueByAccountTwd,
      }),
    [
      accounts,
      allTransactions,
      fxRates,
      investmentValuations.marketValueByAccountTwd,
      manualAssets,
    ],
  );

  const isNetWorthReady =
    !accLoading &&
    !allTxLoading &&
    !manualLoading &&
    !tradesLoading &&
    !fxLoading &&
    !marketLoading;

  useAutoDailySnapshot(isNetWorthReady, {
    netWorthTwd: netWorth.netWorthTwd,
    totalAssetsTwd: netWorth.totalAssetsTwd,
    totalLiabilitiesTwd: netWorth.totalLiabilitiesTwd,
    byAssetClassTwd: netWorth.byAssetClassTwd,
    fxRateDate: netWorth.oldestFxRateDate,
    marketPriceDate: investmentValuations.oldestMarketPriceDate,
  });

  const momDelta = useMemo(
    () => calculateNetWorthMomDelta(snapshots, netWorth.netWorthTwd, todayIso),
    [netWorth.netWorthTwd, snapshots, todayIso],
  );

  const monthly = useMemo(
    () => calculateMonthlyCashflow(monthTransactions, currentMonthKey, fxRates),
    [currentMonthKey, fxRates, monthTransactions],
  );

  const rebalance = useMemo(() => {
    if (!allocationTarget) return null;
    try {
      return calculateRebalanceSummary(netWorth.byAssetClassTwd, allocationTarget);
    } catch {
      return null;
    }
  }, [allocationTarget, netWorth.byAssetClassTwd]);

  const topExpense = monthly.expenseByCategory[0] ?? null;
  const topExpenseCategory = topExpense
    ? categories.find((c) => c.id === topExpense.categoryId)
    : null;

  const overThresholdBuckets = useMemo(
    () => rebalance?.buckets.filter((b) => b.isOverThreshold) ?? [],
    [rebalance],
  );

  const reminders: Array<{ id: string; text: string; linkTo: string; linkLabel: string }> = [];
  if (overThresholdBuckets.length > 0 && rebalance) {
    const names = overThresholdBuckets.map((b) => b.label).join('、');
    reminders.push({
      id: 'rebalance',
      text: `${names} 偏離目標超過 ${formatBpsPercent(rebalance.thresholdBps, 1)}，建議檢視再平衡試算。`,
      linkTo: '/assets?tab=allocation',
      linkLabel: '檢視配置',
    });
  }
  if (netWorth.missingFxCurrencies.length > 0) {
    reminders.push({
      id: 'fx-missing',
      text: `尚無 ${netWorth.missingFxCurrencies.join('、')} 匯率資料，外幣帳戶暫以 0 計入 TWD 淨資產。`,
      linkTo: '/assets',
      linkLabel: '檢視帳戶',
    });
  }
  if (hasStaleQuotes) {
    reminders.push({
      id: 'stale-quotes',
      text: '部分持股報價超過 1 個交易日未更新或尚無報價（價格可能過期）。',
      linkTo: '/investments',
      linkLabel: '檢視投資',
    });
  }

  return (
    <div className="space-y-4">
      {/* 卡片 1：淨資產總覽（經典黑曜石主視覺卡） */}
      <section className="wn-hero-card rounded-3xl p-5">
        <div className="relative flex items-center justify-between">
          <p className="text-xs font-medium tracking-wide text-neutral-400">
            淨資產（TWD）
          </p>
          <Link
            to="/assets?tab=trend"
            className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-neutral-200 transition hover:bg-white/20"
          >
            淨值走勢 →
          </Link>
        </div>

        <p className="relative mt-2 text-3xl font-bold tracking-tight tabular-nums text-white">
          {formatMinorCurrency(netWorth.netWorthTwd, 'TWD')}
        </p>

        <div className="relative mt-2 flex flex-wrap items-center gap-2 text-xs">
          {momDelta ? (
            <span className="inline-flex items-center rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-neutral-100">
              較 {momDelta.referenceDate}{' '}
              <span
                className={cn(
                  'ml-1',
                  momDelta.deltaTwd >= 0 ? 'text-gain' : 'text-loss',
                )}
              >
                {formatMinorCurrency(momDelta.deltaTwd, 'TWD', { showSign: true })}
                {momDelta.deltaRate !== null &&
                  ` (${formatRatePercent(momDelta.deltaRate, 2)})`}
              </span>
            </span>
          ) : (
            <span className="text-neutral-400">
              每日自動記錄快照，累積後將顯示較上月變化
            </span>
          )}
        </div>

        <div className="relative mt-4 grid grid-cols-2 gap-3 border-t border-white/10 pt-3.5 text-xs">
          <div>
            <span className="text-neutral-400">資產總額</span>
            <p className="mt-0.5 font-semibold tabular-nums text-white">
              {formatMinorCurrency(netWorth.totalAssetsTwd, 'TWD')}
            </p>
          </div>
          <div>
            <span className="text-neutral-400">負債總額</span>
            <p className="mt-0.5 font-semibold tabular-nums text-neutral-200">
              {formatMinorCurrency(netWorth.totalLiabilitiesTwd, 'TWD')}
            </p>
          </div>
        </div>
      </section>

      {/* 卡片 2：本月收支 */}
      <section className="wn-card rounded-2xl p-5">
        <div className="flex items-center justify-between">
          <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
            本月收支（{currentMonthKey}）
          </p>
          <Link
            to="/transactions"
            className="text-xs font-semibold text-neutral-900 underline decoration-neutral-300 underline-offset-4 hover:decoration-neutral-900 dark:text-white dark:decoration-neutral-700"
          >
            檢視月報 →
          </Link>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">收入</p>
            <p className="text-gain mt-0.5 text-sm font-bold tabular-nums">
              {formatMinorCurrency(monthly.incomeTwd, 'TWD', { showSign: true })}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">支出</p>
            <p className="text-loss mt-0.5 text-sm font-bold tabular-nums">
              {monthly.expenseTwd > 0
                ? formatMinorCurrency(-monthly.expenseTwd, 'TWD')
                : 'NT$0'}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">結餘</p>
            <p
              className={cn(
                'mt-0.5 text-sm font-bold tabular-nums',
                monthly.netCashflowTwd > 0
                  ? 'text-gain'
                  : monthly.netCashflowTwd < 0
                    ? 'text-loss'
                    : 'text-neutral-950 dark:text-white',
              )}
            >
              {formatMinorCurrency(monthly.netCashflowTwd, 'TWD', { showSign: true })}
            </p>
          </div>
        </div>

        {topExpense && topExpenseCategory && (
          <p className="mt-3 border-t border-neutral-100 pt-2.5 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
            最大支出：
            <span className="font-semibold text-neutral-950 dark:text-white">
              {topExpenseCategory.name}
            </span>{' '}
            {formatMinorCurrency(topExpense.amountTwd, 'TWD')}（
            {formatBpsPercent(topExpense.shareBps, 1)}）
          </p>
        )}
      </section>

      {/* 卡片 3：資產配置 */}
      <section className="wn-card rounded-2xl p-5">
        <div className="flex items-center justify-between">
          <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
            資產配置
          </p>
          <Link
            to="/assets?tab=allocation"
            className="text-xs font-semibold text-neutral-900 underline decoration-neutral-300 underline-offset-4 hover:decoration-neutral-900 dark:text-white dark:decoration-neutral-700"
          >
            {rebalance ? '再平衡試算 →' : '設定目標 →'}
          </Link>
        </div>

        {!rebalance ? (
          <p className="mt-2.5 text-xs text-neutral-500 dark:text-neutral-400">
            尚未設定目標配置比例（總和 100%）。設定後可即時追蹤各類資產實際佔比與偏離度。
          </p>
        ) : (
          <ul className="mt-3 space-y-2.5">
            {rebalance.buckets.slice(0, 4).map((bucket) => (
              <li key={bucket.assetClass} className="space-y-1">
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <span className="font-medium text-neutral-800 dark:text-neutral-200">
                    {bucket.label}
                  </span>
                  <span className="text-neutral-500 dark:text-neutral-400">
                    實際 <b className="text-neutral-950 dark:text-white">{formatBpsPercent(bucket.actualBps, 1)}</b> ／ 目標{' '}
                    {formatBpsPercent(bucket.targetBps, 1)}
                  </span>
                </div>
                <div className="relative h-2 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                  <div
                    className={cn(
                      'h-full rounded-full',
                      bucket.isOverThreshold
                        ? 'bg-amber-500'
                        : 'bg-neutral-950 dark:bg-neutral-100',
                    )}
                    style={{ width: `${Math.min(100, bucket.actualBps / 100)}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 卡片 4：提醒（首頁嚴守最多 4 張卡片原則） */}
      <section className="wn-card rounded-2xl p-5">
        <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">提醒</p>

        {reminders.length === 0 ? (
          <div className="mt-2.5 flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-neutral-900 dark:text-white" />
            <span>目前沒有配置偏離或異常提醒，狀態良好。</span>
          </div>
        ) : (
          <ul className="mt-2.5 space-y-2.5">
            {reminders.map((item) => (
              <li
                key={item.id}
                className="flex items-start justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 p-3 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>{item.text}</span>
                </div>
                <Link
                  to={item.linkTo}
                  className="shrink-0 font-semibold text-amber-900 underline dark:text-amber-300"
                >
                  {item.linkLabel}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
