import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { calculateRebalanceSummary } from '@/domain/allocation';
import {
  calculateMonthlyCashflow,
  calculateMonthlyCashflowComparison,
  calculateNetWorthSummary,
} from '@/domain/balance';
import { calculateMonthlyBudgetProgress } from '@/domain/budget';
import { collectDueRecurringOccurrences } from '@/domain/recurring';
import {
  formatBpsPercent,
  formatMinorCurrency,
  formatRatePercent,
} from '@/domain/money';
import {
  calculateInvestmentMarketValueByAccountTwd,
  calculatePortfolioMetrics,
} from '@/domain/portfolio';
import {
  CompactAllocationDonut,
  getAssetClassColor,
} from '@/features/allocation/AllocationCharts';
import { BudgetFormSheet } from '@/features/budgets/BudgetFormSheet';
import { BudgetProgressSection } from '@/features/budgets/BudgetProgressCard';
import { DueRecurringBanner } from '@/features/recurring/DueRecurringBanner';
import { ReviewerDemoBanner } from '@/features/settings/DemoSeedCard';
import { getTodayIsoDate, shiftMonthKey, toMonthKey } from '@/lib/date';
import { useAccounts, useAllTransactions } from '@/services/accounts.service';
import { useAllocationTarget } from '@/services/allocation.service';
import { useManualAssets } from '@/services/assets.service';
import { useEffectiveMonthlyBudget } from '@/services/budgets.service';
import { useCategories } from '@/services/categories.service';
import { useFxRates, useMarketPrices } from '@/services/market.service';
import { useRecurringRules } from '@/services/recurring.service';
import {
  calculateNetWorthMomDelta,
  useAutoDailySnapshot,
  useSnapshots,
} from '@/services/snapshots.service';
import { useTrades } from '@/services/trades.service';
import { useMonthTransactions } from '@/services/transactions.service';
import type { MetricMomComparison } from '@/types/finance';

function formatMomChangeText(metric: MetricMomComparison): string {
  if (metric.deltaMinor === 0 && metric.previousMinor === 0) {
    return '較上月持平';
  }
  const amountText = formatMinorCurrency(metric.deltaMinor, 'TWD', {
    showSign: true,
  });
  if (metric.deltaRate === null) {
    return `${amountText}（上月 NT$0）`;
  }
  return `${amountText} (${formatRatePercent(metric.deltaRate, 1)})`;
}

export function DashboardPage() {
  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const currentMonthKey = useMemo(() => toMonthKey(todayIso), [todayIso]);
  const prevMonthKey = useMemo(
    () => shiftMonthKey(currentMonthKey, -1),
    [currentMonthKey],
  );

  const [budgetSheetOpen, setBudgetSheetOpen] = useState(false);

  const { data: accounts = [], isLoading: accLoading } = useAccounts();
  const { data: allTransactions = [], isLoading: allTxLoading } =
    useAllTransactions();
  const { data: monthTransactions = [] } =
    useMonthTransactions(currentMonthKey);
  const { data: prevMonthTransactions = [] } =
    useMonthTransactions(prevMonthKey);
  const { data: manualAssets = [], isLoading: manualLoading } =
    useManualAssets();
  const { data: trades = [], isLoading: tradesLoading } = useTrades();
  const { data: categories = [] } = useCategories();
  const { data: fxRates = {}, isLoading: fxLoading } = useFxRates();
  const { data: marketPrices = {}, isLoading: marketLoading } =
    useMarketPrices();
  const { data: snapshots = [] } = useSnapshots();
  const { data: allocationTarget } = useAllocationTarget();
  const { data: recurringRules = [] } = useRecurringRules();
  const { effectiveBudget, source: budgetSource } =
    useEffectiveMonthlyBudget(currentMonthKey);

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

  const missingQuoteCount = useMemo(() => {
    if (trades.length === 0) return 0;
    try {
      return calculatePortfolioMetrics(trades, marketPrices, fxRates, todayIso)
        .positions.filter(
          (p) => p.quantity > 0 && p.quoteFreshness === 'missing',
        ).length;
    } catch {
      return 0;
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

  const prevMonthly = useMemo(
    () =>
      calculateMonthlyCashflow(prevMonthTransactions, prevMonthKey, fxRates),
    [fxRates, prevMonthKey, prevMonthTransactions],
  );

  const cashflowComparison = useMemo(
    () => calculateMonthlyCashflowComparison(monthly, prevMonthly),
    [monthly, prevMonthly],
  );

  const budgetProgress = useMemo(
    () =>
      calculateMonthlyBudgetProgress(monthly, effectiveBudget, budgetSource),
    [budgetSource, effectiveBudget, monthly],
  );

  const dueRecurring = useMemo(
    () => collectDueRecurringOccurrences(recurringRules, todayIso),
    [recurringRules, todayIso],
  );

  const rebalance = useMemo(() => {
    if (!allocationTarget) return null;
    try {
      return calculateRebalanceSummary(
        netWorth.byAssetClassTwd,
        allocationTarget,
      );
    } catch {
      return null;
    }
  }, [allocationTarget, netWorth.byAssetClassTwd]);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const topExpense = monthly.expenseByCategory[0] ?? null;
  const topExpenseCategory = topExpense
    ? categoryMap.get(topExpense.categoryId)
    : null;

  const overThresholdBuckets = useMemo(
    () => rebalance?.buckets.filter((b) => b.isOverThreshold) ?? [],
    [rebalance],
  );

  const reminders: Array<{
    id: string;
    severity: 'danger' | 'warning';
    text: string;
    linkTo: string;
    linkLabel: string;
  }> = [];

  // 到期週期性收支提醒
  if (dueRecurring.totalCount > 0) {
    reminders.push({
      id: 'recurring-due',
      severity: 'warning',
      text: `有 ${dueRecurring.totalCount} 筆週期性收支已到期尚未入帳（來自 ${dueRecurring.ruleCount} 條規則）。`,
      linkTo: '/recurring',
      linkLabel: '前往入帳',
    });
  }

  // 預算超支 / 80% 警示提醒
  if (budgetProgress.total.status === 'exceeded') {
    const overText =
      budgetProgress.total.remainingMinor < 0
        ? `已超支 ${formatMinorCurrency(Math.abs(budgetProgress.total.remainingMinor), 'TWD')}`
        : '已達預算上限';
    reminders.push({
      id: 'budget-total-exceeded',
      severity: 'danger',
      text: `本月總支出已達預算 ${formatBpsPercent(budgetProgress.total.usageBps, 1)}（${overText}）。`,
      linkTo: '/transactions',
      linkLabel: '檢視預算',
    });
  } else if (budgetProgress.total.status === 'warning') {
    reminders.push({
      id: 'budget-total-warning',
      severity: 'warning',
      text: `本月總預算已使用 ${formatBpsPercent(budgetProgress.total.usageBps, 1)}，剩餘 ${formatMinorCurrency(budgetProgress.total.remainingMinor, 'TWD')}。`,
      linkTo: '/transactions',
      linkLabel: '檢視預算',
    });
  }

  if (budgetProgress.exceededCategoryIds.length > 0) {
    const names = budgetProgress.exceededCategoryIds
      .map((id) => categoryMap.get(id)?.name ?? '未分類')
      .join('、');
    reminders.push({
      id: 'budget-cat-exceeded',
      severity: 'danger',
      text: `${names} 預算已達 100% 以上（超支），建議檢視本月支出明細。`,
      linkTo: '/transactions',
      linkLabel: '檢視支出',
    });
  }

  if (budgetProgress.warningCategoryIds.length > 0) {
    const names = budgetProgress.warningCategoryIds
      .map((id) => categoryMap.get(id)?.name ?? '未分類')
      .join('、');
    reminders.push({
      id: 'budget-cat-warning',
      severity: 'warning',
      text: `${names} 分類預算使用率已達 80% 警示線。`,
      linkTo: '/transactions',
      linkLabel: '檢視預算',
    });
  }

  if (overThresholdBuckets.length > 0 && rebalance) {
    const names = overThresholdBuckets.map((b) => b.label).join('、');
    reminders.push({
      id: 'rebalance',
      severity: 'warning',
      text: `${names} 偏離目標超過 ${formatBpsPercent(rebalance.thresholdBps, 1)}，建議檢視再平衡試算。`,
      linkTo: '/assets?tab=allocation',
      linkLabel: '檢視配置',
    });
  }
  if (netWorth.missingFxCurrencies.length > 0) {
    reminders.push({
      id: 'fx-missing',
      severity: 'warning',
      text: `尚無 ${netWorth.missingFxCurrencies.join('、')} 匯率資料，外幣帳戶暫以 0 計入 TWD 淨資產。`,
      linkTo: '/assets',
      linkLabel: '檢視帳戶',
    });
  }
  if (missingQuoteCount > 0) {
    reminders.push({
      id: 'missing-quotes',
      severity: 'warning',
      text: `有 ${missingQuoteCount} 檔持股尚未取得收盤報價，建議檢視或手動執行報價同步排程。`,
      linkTo: '/investments',
      linkLabel: '檢視投資',
    });
  }

  return (
    <div className="space-y-4">
      {/* 評測帳號首次登入且帳本空白時，提供一鍵載入示範資料入口 */}
      <ReviewerDemoBanner
        isEmptyLedger={
          isNetWorthReady &&
          allTransactions.length === 0 &&
          trades.length === 0
        }
      />

      {/* 到期週期性收支檢查與一鍵／自動入帳 */}
      <DueRecurringBanner />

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
            <span className="inline-flex flex-wrap items-center rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-neutral-100">
              {momDelta.isMonthSpan ? '較上月' : '較前次快照'}（
              {momDelta.referenceDate}）
              <span
                className={cn(
                  'ml-1',
                  momDelta.deltaTwd > 0
                    ? 'text-gain'
                    : momDelta.deltaTwd < 0
                      ? 'text-loss'
                      : 'text-neutral-200',
                )}
              >
                {formatMinorCurrency(momDelta.deltaTwd, 'TWD', {
                  showSign: true,
                })}
                {momDelta.deltaRate !== null
                  ? ` (${formatRatePercent(momDelta.deltaRate, 2)})`
                  : '（基準為 NT$0）'}
              </span>
            </span>
          ) : (
            <span className="text-neutral-400">
              尚無上月或前一日快照，每日自動記錄後將顯示較上月增減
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

      {/* 卡片 2：本月收支（含較上月收入／支出變化 ＋ 本月預算進度） */}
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
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              收入
            </p>
            <p className="text-gain mt-0.5 text-sm font-bold tabular-nums">
              {formatMinorCurrency(monthly.incomeTwd, 'TWD', {
                showSign: true,
              })}
            </p>
            {cashflowComparison.hasPreviousMonthData && (
              <p
                className={cn(
                  'mt-1 text-[10px] font-semibold tabular-nums',
                  cashflowComparison.income.deltaMinor > 0
                    ? 'text-gain'
                    : cashflowComparison.income.deltaMinor < 0
                      ? 'text-loss'
                      : 'text-neutral-400 dark:text-neutral-500',
                )}
              >
                {formatMomChangeText(cashflowComparison.income)}
              </p>
            )}
          </div>

          <div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              支出
            </p>
            <p className="text-loss mt-0.5 text-sm font-bold tabular-nums">
              {monthly.expenseTwd > 0
                ? formatMinorCurrency(-monthly.expenseTwd, 'TWD')
                : 'NT$0'}
            </p>
            {cashflowComparison.hasPreviousMonthData && (
              <p
                className={cn(
                  'mt-1 text-[10px] font-semibold tabular-nums',
                  cashflowComparison.expense.deltaMinor > 0
                    ? 'text-loss'
                    : cashflowComparison.expense.deltaMinor < 0
                      ? 'text-gain'
                      : 'text-neutral-400 dark:text-neutral-500',
                )}
              >
                {formatMomChangeText(cashflowComparison.expense)}
              </p>
            )}
          </div>

          <div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              結餘
            </p>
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
              {formatMinorCurrency(monthly.netCashflowTwd, 'TWD', {
                showSign: true,
              })}
            </p>
            {cashflowComparison.hasPreviousMonthData && (
              <p
                className={cn(
                  'mt-1 text-[10px] font-semibold tabular-nums',
                  cashflowComparison.netCashflow.deltaMinor > 0
                    ? 'text-gain'
                    : cashflowComparison.netCashflow.deltaMinor < 0
                      ? 'text-loss'
                      : 'text-neutral-400 dark:text-neutral-500',
                )}
              >
                {formatMomChangeText(cashflowComparison.netCashflow)}
              </p>
            )}
          </div>
        </div>

        {!cashflowComparison.hasPreviousMonthData && (
          <p className="mt-2 text-[11px] text-neutral-400 dark:text-neutral-500">
            尚無上月（{prevMonthKey}）收支紀錄，無法顯示較上月增減對比
          </p>
        )}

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

        {/* 嵌入本月預算進度條 */}
        <BudgetProgressSection
          progress={budgetProgress}
          categories={categories}
          onOpenSettings={() => setBudgetSheetOpen(true)}
          compact
          defaultVisibleCategories={3}
        />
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
          <div className="mt-3 flex flex-col items-center gap-4 sm:flex-row sm:items-center">
            <CompactAllocationDonut
              buckets={rebalance.buckets}
              totalAllocatedAssetsTwd={rebalance.totalAllocatedAssetsTwd}
            />

            <ul className="w-full flex-1 space-y-2.5">
              {rebalance.buckets.slice(0, 4).map((bucket) => {
                const barColor = bucket.isOverThreshold
                  ? '#f59e0b'
                  : getAssetClassColor(bucket.assetClass);
                return (
                  <li key={bucket.assetClass} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: barColor }}
                        />
                        <span className="truncate font-medium text-neutral-800 dark:text-neutral-200">
                          {bucket.label}
                        </span>
                        <span className="hidden text-[11px] text-neutral-400 sm:inline">
                          {formatMinorCurrency(bucket.actualValueTwd, 'TWD')}
                        </span>
                      </div>
                      <span className="shrink-0 text-neutral-500 dark:text-neutral-400">
                        <b className="text-neutral-950 dark:text-white">
                          {formatBpsPercent(bucket.actualBps, 1)}
                        </b>{' '}
                        / {formatBpsPercent(bucket.targetBps, 1)}{' '}
                        <span
                          className={cn(
                            'text-[11px] font-semibold',
                            bucket.isOverThreshold
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-neutral-400 dark:text-neutral-500',
                          )}
                        >
                          ({formatBpsPercent(bucket.driftBps, 1, true)})
                        </span>
                      </span>
                    </div>
                    <div className="relative h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.min(100, bucket.actualBps / 100)}%`,
                          backgroundColor: barColor,
                        }}
                      />
                      <div
                        className="absolute top-0 bottom-0 w-0.5 bg-neutral-950/70 dark:bg-white/70"
                        style={{
                          left: `${Math.min(100, bucket.targetBps / 100)}%`,
                        }}
                      />
                    </div>
                  </li>
                );
              })}
              {rebalance.buckets.length > 4 && (
                <li className="text-[11px] text-neutral-400 dark:text-neutral-500">
                  尚有 {rebalance.buckets.length - 4} 個資產類別，點擊「再平衡試算」檢視完整圖表
                </li>
              )}
            </ul>
          </div>
        )}
      </section>

      {/* 卡片 4：提醒（首頁嚴守最多 4 張卡片原則） */}
      <section className="wn-card rounded-2xl p-5">
        <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
          提醒
        </p>

        {reminders.length === 0 ? (
          <div className="mt-2.5 flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-neutral-900 dark:text-white" />
            <span>目前沒有預算超支、配置偏離或異常提醒，狀態良好。</span>
          </div>
        ) : (
          <ul className="mt-2.5 space-y-2.5">
            {reminders.map((item) => {
              const isDanger = item.severity === 'danger';
              return (
                <li
                  key={item.id}
                  className={cn(
                    'flex items-start justify-between gap-2 rounded-xl border p-3 text-xs',
                    isDanger
                      ? 'border-rose-200/90 bg-rose-50/80 text-rose-950 dark:border-rose-900/60 dark:bg-rose-950/35 dark:text-rose-200'
                      : 'border-amber-200/80 bg-amber-50/70 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200',
                  )}
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle
                      className={cn(
                        'mt-0.5 h-4 w-4 shrink-0',
                        isDanger
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400',
                      )}
                    />
                    <span>{item.text}</span>
                  </div>
                  <Link
                    to={item.linkTo}
                    className={cn(
                      'shrink-0 font-semibold underline',
                      isDanger
                        ? 'text-rose-800 dark:text-rose-300'
                        : 'text-amber-900 dark:text-amber-300',
                    )}
                  >
                    {item.linkLabel}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <BudgetFormSheet
        open={budgetSheetOpen}
        onOpenChange={setBudgetSheetOpen}
        monthKey={currentMonthKey}
        categories={categories}
      />
    </div>
  );
}
