import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Repeat,
  Scale,
  Search,
  X,
} from 'lucide-react';
import { cn } from '@/components/ui/cn';
import {
  calculateMonthlyCashflow,
  calculateMonthlyCashflowComparison,
} from '@/domain/balance';
import { calculateMonthlyBudgetProgress } from '@/domain/budget';
import {
  formatBpsPercent,
  formatMinorCurrency,
  formatRatePercent,
} from '@/domain/money';
import { BudgetFormSheet } from '@/features/budgets/BudgetFormSheet';
import { BudgetProgressSection } from '@/features/budgets/BudgetProgressCard';
import { DueRecurringBanner } from '@/features/recurring/DueRecurringBanner';
import { CategoryBreakdownChart } from '@/features/transactions/CategoryBreakdownChart';
import { QuickTransactionSheet } from '@/features/transactions/QuickTransactionSheet';
import { getTodayIsoDate, shiftMonthKey, toMonthKey } from '@/lib/date';
import { useAccounts } from '@/services/accounts.service';
import { useEffectiveMonthlyBudget } from '@/services/budgets.service';
import { useCategories } from '@/services/categories.service';
import { useFxRates } from '@/services/market.service';
import { useMonthTransactions } from '@/services/transactions.service';
import type {
  CategoryKind,
  MetricMomComparison,
  MonthKey,
  Transaction,
} from '@/types/finance';

function formatMonthTitle(monthKey: MonthKey): string {
  const [y, m] = monthKey.split('-').map(Number);
  return `${y} 年 ${m} 月`;
}

function formatMomBadge(metric: MetricMomComparison): string {
  if (metric.deltaMinor === 0 && metric.previousMinor === 0) {
    return '較上月持平';
  }
  const amount = formatMinorCurrency(metric.deltaMinor, 'TWD', {
    showSign: true,
  });
  if (metric.deltaRate === null) {
    return `${amount}（上月 NT$0）`;
  }
  return `${amount} (${formatRatePercent(metric.deltaRate, 1)})`;
}

export function TransactionsPage() {
  const currentMonthKey = useMemo(() => toMonthKey(getTodayIsoDate()), []);
  const [monthKey, setMonthKey] = useState<MonthKey>(currentMonthKey);
  const prevMonthKey = useMemo(() => shiftMonthKey(monthKey, -1), [monthKey]);
  const [viewMode, setViewMode] = useState<'list' | 'report'>('list');
  const [reportKind, setReportKind] = useState<CategoryKind>('expense');

  // 篩選狀態
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [keyword, setKeyword] = useState('');

  // 編輯與預算抽屜狀態
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [budgetSheetOpen, setBudgetSheetOpen] = useState(false);

  const {
    data: transactions = [],
    isLoading,
    error,
  } = useMonthTransactions(monthKey);
  const { data: prevTransactions = [] } = useMonthTransactions(prevMonthKey);
  const { data: accounts = [] } = useAccounts();
  const { data: categories = [] } = useCategories();
  const { data: fxRates = {} } = useFxRates();
  const { effectiveBudget, source: budgetSource } =
    useEffectiveMonthlyBudget(monthKey);

  const accountMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts],
  );
  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  // 月報收支計算（嚴格排除 transfer 與 adjust，支援外幣換算 TWD）
  const monthlySummary = useMemo(
    () => calculateMonthlyCashflow(transactions, monthKey, fxRates),
    [fxRates, monthKey, transactions],
  );

  const prevMonthlySummary = useMemo(
    () => calculateMonthlyCashflow(prevTransactions, prevMonthKey, fxRates),
    [fxRates, prevMonthKey, prevTransactions],
  );

  const cashflowComparison = useMemo(
    () => calculateMonthlyCashflowComparison(monthlySummary, prevMonthlySummary),
    [monthlySummary, prevMonthlySummary],
  );

  const budgetProgress = useMemo(
    () =>
      calculateMonthlyBudgetProgress(
        monthlySummary,
        effectiveBudget,
        budgetSource,
      ),
    [budgetSource, effectiveBudget, monthlySummary],
  );

  // 套用類別、帳戶與關鍵字篩選
  const filteredTransactions = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (selectedCategoryId) {
        if (tx.type !== 'expense' && tx.type !== 'income') return false;
        if (tx.categoryId !== selectedCategoryId) return false;
      }

      if (selectedAccountId) {
        const matchesSource = tx.accountId === selectedAccountId;
        const matchesDest =
          tx.type === 'transfer' && tx.toAccountId === selectedAccountId;
        if (!matchesSource && !matchesDest) return false;
      }

      if (q) {
        const accName = accountMap.get(tx.accountId)?.name.toLowerCase() ?? '';
        const toAccName =
          tx.type === 'transfer'
            ? (accountMap.get(tx.toAccountId)?.name.toLowerCase() ?? '')
            : '';
        const catName =
          tx.type === 'expense' || tx.type === 'income'
            ? (categoryMap.get(tx.categoryId)?.name.toLowerCase() ?? '')
            : '';
        const noteText = (tx.note ?? '').toLowerCase();
        const tagsText = (tx.tags ?? []).join(' ').toLowerCase();

        const haystack = `${accName} ${toAccName} ${catName} ${noteText} ${tagsText}`;
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [
    accountMap,
    categoryMap,
    keyword,
    selectedAccountId,
    selectedCategoryId,
    transactions,
  ]);

  // 依日期分組
  const groupedByDate = useMemo(() => {
    const groups = new Map<string, Transaction[]>();
    for (const tx of filteredTransactions) {
      const list = groups.get(tx.date) ?? [];
      list.push(tx);
      groups.set(tx.date, list);
    }
    return Array.from(groups.entries()).sort(([d1], [d2]) =>
      d2.localeCompare(d1),
    );
  }, [filteredTransactions]);

  const hasFilters = Boolean(
    selectedCategoryId || selectedAccountId || keyword.trim(),
  );

  const activeRanking =
    reportKind === 'expense'
      ? monthlySummary.expenseByCategory
      : monthlySummary.incomeByCategory;

  const activeTotal =
    reportKind === 'expense'
      ? monthlySummary.expenseTwd
      : monthlySummary.incomeTwd;

  const chartSlices = useMemo(
    () =>
      activeRanking.map((item) => {
        const cat = categoryMap.get(item.categoryId);
        return {
          name: cat?.name ?? '未分類',
          value: item.amountTwd,
          color: cat?.color ?? '#64748b',
        };
      }),
    [activeRanking, categoryMap],
  );

  return (
    <div className="space-y-4">
      {/* 到期週期性收支檢查與一鍵／自動入帳 */}
      <DueRecurringBanner />

      {/* 月份切換列與週期規則捷徑 */}
      <div className="flex items-center gap-2">
        <div className="flex flex-1 items-center justify-between rounded-2xl border border-neutral-200 bg-white px-3 py-2.5 dark:border-neutral-800 dark:bg-[#141414]">
          <button
            type="button"
            aria-label="上個月"
            onClick={() => setMonthKey((m) => shiftMonthKey(m, -1))}
            className="rounded-xl p-1.5 text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>

          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-neutral-900 dark:text-white">
              {formatMonthTitle(monthKey)}
            </span>
            {monthKey !== currentMonthKey && (
              <button
                type="button"
                onClick={() => setMonthKey(currentMonthKey)}
                className="rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-semibold text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200"
              >
                本月
              </button>
            )}
          </div>

          <button
            type="button"
            aria-label="下個月"
            onClick={() => setMonthKey((m) => shiftMonthKey(m, 1))}
            className="rounded-xl p-1.5 text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>

        <Link
          to="/recurring"
          aria-label="週期性收支管理"
          title="週期性收支管理"
          className="inline-flex shrink-0 items-center gap-1 rounded-2xl border border-neutral-200 bg-white px-3 py-3 text-xs font-semibold text-neutral-700 transition hover:bg-neutral-50 dark:border-neutral-800 dark:bg-[#141414] dark:text-neutral-200 dark:hover:bg-neutral-800"
        >
          <Repeat className="h-4 w-4" />
          <span className="hidden sm:inline">週期收支</span>
        </Link>
      </div>

      {/* 本月收支摘要 ＋ 與上月（YYYY-MM - 1）對比 */}
      <section className="rounded-2xl border border-neutral-200 bg-white p-3.5 shadow-2xs dark:border-neutral-800 dark:bg-[#141414]">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              月收入
            </p>
            <p className="text-gain mt-0.5 text-sm font-bold tabular-nums">
              {formatMinorCurrency(monthlySummary.incomeTwd, 'TWD', {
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
                {formatMomBadge(cashflowComparison.income)}
              </p>
            )}
          </div>

          <div className="border-x border-neutral-100 dark:border-neutral-800">
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              月支出
            </p>
            <p className="text-loss mt-0.5 text-sm font-bold tabular-nums">
              {monthlySummary.expenseTwd > 0
                ? formatMinorCurrency(-monthlySummary.expenseTwd, 'TWD')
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
                {formatMomBadge(cashflowComparison.expense)}
              </p>
            )}
          </div>

          <div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              月結餘
            </p>
            <p
              className={cn(
                'mt-0.5 text-sm font-bold tabular-nums',
                monthlySummary.netCashflowTwd > 0
                  ? 'text-gain'
                  : monthlySummary.netCashflowTwd < 0
                    ? 'text-loss'
                    : 'text-neutral-900 dark:text-white',
              )}
            >
              {formatMinorCurrency(monthlySummary.netCashflowTwd, 'TWD', {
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
                {formatMomBadge(cashflowComparison.netCashflow)}
              </p>
            )}
          </div>
        </div>

        <p className="mt-2.5 border-t border-neutral-100 pt-2 text-center text-[11px] text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
          {cashflowComparison.hasPreviousMonthData
            ? `較上月（${prevMonthKey}）對比：上月收入 ${formatMinorCurrency(prevMonthlySummary.incomeTwd, 'TWD')}、支出 ${formatMinorCurrency(prevMonthlySummary.expenseTwd, 'TWD')}、結餘 ${formatMinorCurrency(prevMonthlySummary.netCashflowTwd, 'TWD', { showSign: true })}`
            : `尚無上月（${prevMonthKey}）收支紀錄，無法計算月增減對比`}
        </p>
      </section>

      {/* 本月收支預算進度條 */}
      <BudgetProgressSection
        progress={budgetProgress}
        categories={categories}
        onOpenSettings={() => setBudgetSheetOpen(true)}
        defaultVisibleCategories={3}
      />

      {/* 明細 / 月報 切換 */}
      <div className="grid grid-cols-2 rounded-xl bg-neutral-200/70 p-1 dark:bg-neutral-800">
        <button
          type="button"
          onClick={() => setViewMode('list')}
          className={cn(
            'rounded-lg py-1.5 text-xs font-semibold transition',
            viewMode === 'list'
              ? 'bg-white text-neutral-900 shadow-2xs dark:bg-[#141414] dark:text-white'
              : 'text-neutral-600 dark:text-neutral-400',
          )}
        >
          交易明細（{transactions.length}）
        </button>
        <button
          type="button"
          onClick={() => setViewMode('report')}
          className={cn(
            'rounded-lg py-1.5 text-xs font-semibold transition',
            viewMode === 'report'
              ? 'bg-white text-neutral-900 shadow-2xs dark:bg-[#141414] dark:text-white'
              : 'text-neutral-600 dark:text-neutral-400',
          )}
        >
          月報類別與對比
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          載入交易失敗：
          {error instanceof Error ? error.message : '請確認 Firestore 索引已建立'}
        </div>
      )}

      {viewMode === 'list' ? (
        <div className="space-y-3">
          {/* 篩選列：關鍵字 / 類別 / 帳戶 */}
          <div className="space-y-2 rounded-2xl border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-[#141414]">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜尋備註、標籤、類別或帳戶..."
                className="w-full rounded-xl border border-neutral-200 bg-neutral-50 py-2 pr-8 pl-9 text-xs outline-none focus:border-neutral-950 focus:bg-white dark:border-neutral-700 dark:bg-neutral-800 dark:focus:border-white"
              />
              {keyword && (
                <button
                  type="button"
                  aria-label="清除搜尋"
                  onClick={() => setKeyword('')}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-neutral-400"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={selectedCategoryId}
                onChange={(e) => setSelectedCategoryId(e.target.value)}
                className="rounded-xl border border-neutral-200 bg-white px-2.5 py-1.5 text-xs outline-none dark:border-neutral-700 dark:bg-neutral-800"
              >
                <option value="">全部類別</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.kind === 'expense' ? '支｜' : '收｜'}
                    {cat.name}
                  </option>
                ))}
              </select>

              <select
                value={selectedAccountId}
                onChange={(e) => setSelectedAccountId(e.target.value)}
                className="rounded-xl border border-neutral-200 bg-white px-2.5 py-1.5 text-xs outline-none dark:border-neutral-700 dark:bg-neutral-800"
              >
                <option value="">全部帳戶</option>
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </div>

            {hasFilters && (
              <div className="flex items-center justify-between pt-0.5 text-[11px] text-neutral-500">
                <span>符合條件：{filteredTransactions.length} 筆</span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategoryId('');
                    setSelectedAccountId('');
                    setKeyword('');
                  }}
                  className="font-semibold text-neutral-900 dark:text-white"
                >
                  清除篩選
                </button>
              </div>
            )}
          </div>

          {/* 交易明細分日列表 */}
          {isLoading ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-16 animate-pulse rounded-2xl bg-neutral-200/70 dark:bg-neutral-800/70"
                />
              ))}
            </div>
          ) : groupedByDate.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">
              {hasFilters
                ? '沒有符合篩選條件的交易紀錄'
                : '本月尚無記帳紀錄，點右下角「＋」開始 10 秒記帳'}
            </div>
          ) : (
            <div className="space-y-3">
              {groupedByDate.map(([dateStr, dayTxs]) => {
                const dayExpense = dayTxs
                  .filter((t) => t.type === 'expense' && t.currency === 'TWD')
                  .reduce((sum, t) => sum + t.amountMinor, 0);
                const dayIncome = dayTxs
                  .filter((t) => t.type === 'income' && t.currency === 'TWD')
                  .reduce((sum, t) => sum + t.amountMinor, 0);

                return (
                  <section
                    key={dateStr}
                    className="overflow-hidden rounded-2xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#141414]"
                  >
                    <div className="flex items-center justify-between bg-neutral-50 px-4 py-2 text-xs dark:bg-neutral-800/60">
                      <span className="font-semibold text-neutral-700 dark:text-neutral-200">
                        {dateStr}
                      </span>
                      <span className="tabular-nums text-neutral-500 dark:text-neutral-400">
                        {dayIncome > 0 &&
                          `收 +${dayIncome.toLocaleString('zh-TW')} `}
                        {dayExpense > 0 &&
                          `支 -${dayExpense.toLocaleString('zh-TW')}`}
                      </span>
                    </div>

                    <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
                      {dayTxs.map((tx) => {
                        const accName =
                          accountMap.get(tx.accountId)?.name ?? '未知帳戶';

                        let title = '餘額調整';
                        let subtitle = accName;
                        let dotColor = '#64748b';
                        let amountDisplay = '';
                        let amountClass = 'text-neutral-900 dark:text-white';

                        if (tx.type === 'expense' || tx.type === 'income') {
                          const cat = categoryMap.get(tx.categoryId);
                          title = cat?.name ?? '未分類';
                          dotColor = cat?.color ?? '#64748b';
                          subtitle = tx.note
                            ? `${accName} · ${tx.note}`
                            : accName;
                          const signed =
                            tx.type === 'income'
                              ? tx.amountMinor
                              : -tx.amountMinor;
                          amountDisplay = formatMinorCurrency(
                            signed,
                            tx.currency,
                            { showSign: true },
                          );
                          amountClass =
                            tx.type === 'income' ? 'text-gain' : 'text-loss';
                        } else if (tx.type === 'transfer') {
                          const toName =
                            accountMap.get(tx.toAccountId)?.name ?? '目標帳戶';
                          title = `轉帳：${accName} → ${toName}`;
                          subtitle = tx.note || '不計入月收支';
                          amountDisplay = formatMinorCurrency(
                            tx.amountMinor,
                            tx.currency,
                          );
                          amountClass = 'text-neutral-900 dark:text-white';
                        } else {
                          title = '餘額調整';
                          subtitle = tx.note
                            ? `${accName} · ${tx.note}`
                            : accName;
                          amountDisplay = formatMinorCurrency(
                            tx.amountMinor,
                            tx.currency,
                            { showSign: true },
                          );
                          amountClass =
                            'text-neutral-600 dark:text-neutral-300';
                        }

                        return (
                          <li key={tx.id}>
                            <button
                              type="button"
                              onClick={() => setEditingTx(tx)}
                              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                {tx.type === 'transfer' ? (
                                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
                                    <ArrowLeftRight className="h-4 w-4" />
                                  </span>
                                ) : tx.type === 'adjust' ? (
                                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                                    <Scale className="h-4 w-4" />
                                  </span>
                                ) : (
                                  <span
                                    className="h-3 w-3 shrink-0 rounded-full"
                                    style={{ backgroundColor: dotColor }}
                                  />
                                )}

                                <div className="min-w-0">
                                  <p className="truncate text-sm font-medium text-neutral-900 dark:text-white">
                                    {title}
                                  </p>
                                  <p className="truncate text-xs text-neutral-500 dark:text-neutral-400">
                                    {subtitle}
                                  </p>
                                  {tx.tags && tx.tags.length > 0 && (
                                    <div className="mt-1 flex flex-wrap gap-1">
                                      {tx.tags.map((tag) => (
                                        <span
                                          key={tag}
                                          className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-[10px] text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
                                        >
                                          #{tag}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <span
                                className={cn(
                                  'shrink-0 text-sm font-bold tabular-nums',
                                  amountClass,
                                )}
                              >
                                {amountDisplay}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* 月報類別佔比 ＋ 主要支出類別月增減變化 */
        <div className="space-y-4">
          <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-[#141414]">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-neutral-900 dark:text-white">
                {formatMonthTitle(monthKey)} 類別佔比排行
              </h2>
              <div className="flex rounded-lg bg-neutral-100 p-0.5 text-xs dark:bg-neutral-800">
                {(['expense', 'income'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setReportKind(k)}
                    className={cn(
                      'rounded-md px-2.5 py-1 font-medium',
                      reportKind === k
                        ? 'bg-white text-neutral-900 shadow-2xs dark:bg-[#141414] dark:text-white'
                        : 'text-neutral-500 dark:text-neutral-400',
                    )}
                  >
                    {k === 'expense' ? '支出' : '收入'}
                  </button>
                ))}
              </div>
            </div>

            {activeRanking.length === 0 ? (
              <p className="py-10 text-center text-sm text-neutral-500 dark:text-neutral-400">
                本月尚無{reportKind === 'expense' ? '支出' : '收入'}紀錄
              </p>
            ) : (
              <>
                <CategoryBreakdownChart
                  slices={chartSlices}
                  centerLabel={
                    reportKind === 'expense' ? '本月總支出' : '本月總收入'
                  }
                  totalMinor={activeTotal}
                />

                <ul className="space-y-3">
                  {activeRanking.map((item) => {
                    const cat = categoryMap.get(item.categoryId);
                    const pctWidth = Math.min(100, item.shareBps / 100);
                    return (
                      <li key={item.categoryId} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 rounded-full"
                              style={{
                                backgroundColor: cat?.color ?? '#64748b',
                              }}
                            />
                            <span className="font-semibold text-neutral-900 dark:text-white">
                              {cat?.name ?? '未分類'}
                            </span>
                            <span className="text-neutral-400">
                              ({item.count} 筆)
                            </span>
                          </div>
                          <div className="flex items-center gap-2 tabular-nums">
                            <span className="font-bold text-neutral-900 dark:text-white">
                              {formatMinorCurrency(item.amountTwd, 'TWD')}
                            </span>
                            <span className="w-12 text-right text-neutral-500 dark:text-neutral-400">
                              {formatBpsPercent(item.shareBps, 1)}
                            </span>
                          </div>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${pctWidth}%`,
                              backgroundColor: cat?.color ?? '#64748b',
                            }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </section>

          {/* 主要支出類別月增減變化（較上月 YYYY-MM - 1） */}
          <section className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-[#141414]">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-neutral-900 dark:text-white">
                主要支出類別月增減
              </h2>
              <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                對比 {prevMonthKey}
              </span>
            </div>

            {!cashflowComparison.hasPreviousMonthData ? (
              <p className="py-4 text-center text-xs text-neutral-500 dark:text-neutral-400">
                上月（{prevMonthKey}）尚無收支紀錄，無法比較各支出類別的月增減變化。
              </p>
            ) : cashflowComparison.expenseCategoryChanges.length === 0 ? (
              <p className="py-4 text-center text-xs text-neutral-500 dark:text-neutral-400">
                本月與上月皆無支出紀錄。
              </p>
            ) : (
              <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {cashflowComparison.expenseCategoryChanges
                  .slice(0, 8)
                  .map((item) => {
                    const cat = categoryMap.get(item.categoryId);
                    const deltaClass =
                      item.deltaMinor > 0
                        ? 'text-loss'
                        : item.deltaMinor < 0
                          ? 'text-gain'
                          : 'text-neutral-500 dark:text-neutral-400';

                    return (
                      <li
                        key={item.categoryId}
                        className="flex items-center justify-between gap-3 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor: cat?.color ?? '#64748b',
                              }}
                            />
                            <span className="truncate font-semibold text-neutral-900 dark:text-white">
                              {cat?.name ?? '未分類'}
                            </span>
                          </div>
                          <p className="mt-0.5 pl-4.5 text-[11px] tabular-nums text-neutral-500 dark:text-neutral-400">
                            本月 {formatMinorCurrency(item.currentMinor, 'TWD')}{' '}
                            · 上月{' '}
                            {formatMinorCurrency(item.previousMinor, 'TWD')}
                          </p>
                        </div>

                        <div className="shrink-0 text-right tabular-nums">
                          <p className={cn('font-bold', deltaClass)}>
                            {formatMinorCurrency(item.deltaMinor, 'TWD', {
                              showSign: true,
                            })}
                          </p>
                          <p className={cn('text-[11px]', deltaClass)}>
                            {item.deltaRate !== null
                              ? formatRatePercent(item.deltaRate, 1)
                              : item.previousMinor === 0 &&
                                  item.currentMinor > 0
                                ? '上月 NT$0（新增）'
                                : '無變化'}
                          </p>
                        </div>
                      </li>
                    );
                  })}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* 點擊任一筆交易即可編輯或刪除 */}
      <QuickTransactionSheet
        open={Boolean(editingTx)}
        onOpenChange={(open) => {
          if (!open) setEditingTx(null);
        }}
        editingTransaction={editingTx}
      />

      {/* 該月預算設定抽屜 */}
      <BudgetFormSheet
        open={budgetSheetOpen}
        onOpenChange={setBudgetSheetOpen}
        monthKey={monthKey}
        categories={categories}
      />
    </div>
  );
}
