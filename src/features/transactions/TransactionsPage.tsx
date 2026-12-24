import { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Scale,
  Search,
  X,
} from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { calculateMonthlyCashflow } from '@/domain/balance';
import { formatBpsPercent, formatMinorCurrency } from '@/domain/money';
import { CategoryBreakdownChart } from '@/features/transactions/CategoryBreakdownChart';
import { QuickTransactionSheet } from '@/features/transactions/QuickTransactionSheet';
import { getTodayIsoDate, toMonthKey } from '@/lib/date';
import { useAccounts } from '@/services/accounts.service';
import { useCategories } from '@/services/categories.service';
import { useMonthTransactions } from '@/services/transactions.service';
import type { CategoryKind, MonthKey, Transaction } from '@/types/finance';

function shiftMonthKey(monthKey: MonthKey, deltaMonths: number): MonthKey {
  const [y, m] = monthKey.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  const nextY = date.getUTCFullYear();
  const nextM = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${nextY}-${nextM}`;
}

function formatMonthTitle(monthKey: MonthKey): string {
  const [y, m] = monthKey.split('-').map(Number);
  return `${y} 年 ${m} 月`;
}

export function TransactionsPage() {
  const currentMonthKey = useMemo(() => toMonthKey(getTodayIsoDate()), []);
  const [monthKey, setMonthKey] = useState<MonthKey>(currentMonthKey);
  const [viewMode, setViewMode] = useState<'list' | 'report'>('list');
  const [reportKind, setReportKind] = useState<CategoryKind>('expense');

  // 篩選狀態
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [keyword, setKeyword] = useState('');

  // 編輯抽屜狀態
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  const { data: transactions = [], isLoading, error } = useMonthTransactions(monthKey);
  const { data: accounts = [] } = useAccounts();
  const { data: categories = [] } = useCategories();

  const accountMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts],
  );
  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  // 月報收支計算（嚴格排除 transfer 與 adjust）
  const monthlySummary = useMemo(
    () => calculateMonthlyCashflow(transactions, monthKey, {}),
    [monthKey, transactions],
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
    return Array.from(groups.entries()).sort(([d1], [d2]) => d2.localeCompare(d1));
  }, [filteredTransactions]);

  const hasFilters = Boolean(selectedCategoryId || selectedAccountId || keyword.trim());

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
      {/* 月份切換列 */}
      <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          aria-label="上個月"
          onClick={() => setMonthKey((m) => shiftMonthKey(m, -1))}
          className="rounded-xl p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-slate-900 dark:text-white">
            {formatMonthTitle(monthKey)}
          </span>
          {monthKey !== currentMonthKey && (
            <button
              type="button"
              onClick={() => setMonthKey(currentMonthKey)}
              className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
            >
              本月
            </button>
          )}
        </div>

        <button
          type="button"
          aria-label="下個月"
          onClick={() => setMonthKey((m) => shiftMonthKey(m, 1))}
          className="rounded-xl p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {/* 本月收支摘要（不含轉帳與調整） */}
      <section className="grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-white p-3.5 text-center shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">月收入</p>
          <p className="text-gain mt-0.5 text-sm font-bold tabular-nums">
            {formatMinorCurrency(monthlySummary.incomeTwd, 'TWD', { showSign: true })}
          </p>
        </div>
        <div className="border-x border-slate-100 dark:border-slate-800">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">月支出</p>
          <p className="text-loss mt-0.5 text-sm font-bold tabular-nums">
            {monthlySummary.expenseTwd > 0
              ? formatMinorCurrency(-monthlySummary.expenseTwd, 'TWD')
              : 'NT$0'}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">月結餘</p>
          <p
            className={cn(
              'mt-0.5 text-sm font-bold tabular-nums',
              monthlySummary.netCashflowTwd > 0
                ? 'text-gain'
                : monthlySummary.netCashflowTwd < 0
                  ? 'text-loss'
                  : 'text-slate-900 dark:text-white',
            )}
          >
            {formatMinorCurrency(monthlySummary.netCashflowTwd, 'TWD', {
              showSign: true,
            })}
          </p>
        </div>
      </section>

      {/* 明細 / 月報 切換 */}
      <div className="grid grid-cols-2 rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800">
        <button
          type="button"
          onClick={() => setViewMode('list')}
          className={cn(
            'rounded-lg py-1.5 text-xs font-semibold transition',
            viewMode === 'list'
              ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
              : 'text-slate-600 dark:text-slate-400',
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
              ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
              : 'text-slate-600 dark:text-slate-400',
          )}
        >
          月報類別佔比
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          載入交易失敗：{error instanceof Error ? error.message : '請確認 Firestore 索引已建立'}
        </div>
      )}

      {viewMode === 'list' ? (
        <div className="space-y-3">
          {/* 篩選列：關鍵字 / 類別 / 帳戶 */}
          <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜尋備註、標籤、類別或帳戶..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-8 pl-9 text-xs outline-none focus:border-sky-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800"
              />
              {keyword && (
                <button
                  type="button"
                  aria-label="清除搜尋"
                  onClick={() => setKeyword('')}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={selectedCategoryId}
                onChange={(e) => setSelectedCategoryId(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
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
                className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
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
              <div className="flex items-center justify-between pt-0.5 text-[11px] text-slate-500">
                <span>符合條件：{filteredTransactions.length} 筆</span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategoryId('');
                    setSelectedAccountId('');
                    setKeyword('');
                  }}
                  className="font-semibold text-sky-600 dark:text-sky-400"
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
                  className="h-16 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/70"
                />
              ))}
            </div>
          ) : groupedByDate.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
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
                    className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex items-center justify-between bg-slate-50 px-4 py-2 text-xs dark:bg-slate-800/60">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {dateStr}
                      </span>
                      <span className="tabular-nums text-slate-500 dark:text-slate-400">
                        {dayIncome > 0 && `收 +${dayIncome.toLocaleString('zh-TW')} `}
                        {dayExpense > 0 && `支 -${dayExpense.toLocaleString('zh-TW')}`}
                      </span>
                    </div>

                    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                      {dayTxs.map((tx) => {
                        const accName = accountMap.get(tx.accountId)?.name ?? '未知帳戶';

                        let title = '餘額調整';
                        let subtitle = accName;
                        let dotColor = '#64748b';
                        let amountDisplay = '';
                        let amountClass = 'text-slate-900 dark:text-white';

                        if (tx.type === 'expense' || tx.type === 'income') {
                          const cat = categoryMap.get(tx.categoryId);
                          title = cat?.name ?? '未分類';
                          dotColor = cat?.color ?? '#64748b';
                          subtitle = tx.note ? `${accName} · ${tx.note}` : accName;
                          const signed =
                            tx.type === 'income' ? tx.amountMinor : -tx.amountMinor;
                          amountDisplay = formatMinorCurrency(signed, tx.currency, {
                            showSign: true,
                          });
                          amountClass = tx.type === 'income' ? 'text-gain' : 'text-loss';
                        } else if (tx.type === 'transfer') {
                          const toName =
                            accountMap.get(tx.toAccountId)?.name ?? '目標帳戶';
                          title = `轉帳：${accName} → ${toName}`;
                          subtitle = tx.note || '不計入月收支';
                          amountDisplay = formatMinorCurrency(tx.amountMinor, tx.currency);
                          amountClass = 'text-sky-600 dark:text-sky-400';
                        } else {
                          title = '餘額調整';
                          subtitle = tx.note ? `${accName} · ${tx.note}` : accName;
                          amountDisplay = formatMinorCurrency(
                            tx.amountMinor,
                            tx.currency,
                            { showSign: true },
                          );
                          amountClass = 'text-slate-600 dark:text-slate-300';
                        }

                        return (
                          <li key={tx.id}>
                            <button
                              type="button"
                              onClick={() => setEditingTx(tx)}
                              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/50"
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                {tx.type === 'transfer' ? (
                                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
                                    <ArrowLeftRight className="h-4 w-4" />
                                  </span>
                                ) : tx.type === 'adjust' ? (
                                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                    <Scale className="h-4 w-4" />
                                  </span>
                                ) : (
                                  <span
                                    className="h-3 w-3 shrink-0 rounded-full"
                                    style={{ backgroundColor: dotColor }}
                                  />
                                )}

                                <div className="min-w-0">
                                  <p className="truncate text-sm font-medium text-slate-900 dark:text-white">
                                    {title}
                                  </p>
                                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                                    {subtitle}
                                  </p>
                                  {tx.tags && tx.tags.length > 0 && (
                                    <div className="mt-1 flex flex-wrap gap-1">
                                      {tx.tags.map((tag) => (
                                        <span
                                          key={tag}
                                          className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300"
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
        /* 月報類別佔比檢視 */
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {formatMonthTitle(monthKey)} 類別佔比排行
            </h2>
            <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs dark:bg-slate-800">
              {(['expense', 'income'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setReportKind(k)}
                  className={cn(
                    'rounded-md px-2.5 py-1 font-medium',
                    reportKind === k
                      ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-500 dark:text-slate-400',
                  )}
                >
                  {k === 'expense' ? '支出' : '收入'}
                </button>
              ))}
            </div>
          </div>

          {activeRanking.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              本月尚無{reportKind === 'expense' ? '支出' : '收入'}紀錄
            </p>
          ) : (
            <>
              <CategoryBreakdownChart
                slices={chartSlices}
                centerLabel={reportKind === 'expense' ? '本月總支出' : '本月總收入'}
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
                            style={{ backgroundColor: cat?.color ?? '#64748b' }}
                          />
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {cat?.name ?? '未分類'}
                          </span>
                          <span className="text-slate-400">({item.count} 筆)</span>
                        </div>
                        <div className="flex items-center gap-2 tabular-nums">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {formatMinorCurrency(item.amountTwd, 'TWD')}
                          </span>
                          <span className="w-12 text-right text-slate-500 dark:text-slate-400">
                            {formatBpsPercent(item.shareBps, 1)}
                          </span>
                        </div>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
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
      )}

      {/* 點擊任一筆交易即可編輯或刪除 */}
      <QuickTransactionSheet
        open={Boolean(editingTx)}
        onOpenChange={(open) => {
          if (!open) setEditingTx(null);
        }}
        editingTransaction={editingTx}
      />
    </div>
  );
}
