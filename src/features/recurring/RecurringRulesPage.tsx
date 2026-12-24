import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarClock,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  Trash2,
} from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { formatMinorCurrency } from '@/domain/money';
import {
  computeDueDatesForRule,
  describeRecurringSchedule,
  getNextScheduledDate,
} from '@/domain/recurring';
import { DueRecurringBanner } from '@/features/recurring/DueRecurringBanner';
import { RecurringRuleFormSheet } from '@/features/recurring/RecurringRuleFormSheet';
import { getTodayIsoDate } from '@/lib/date';
import { useAccounts } from '@/services/accounts.service';
import { useCategories } from '@/services/categories.service';
import {
  useDeleteRecurringRule,
  useRecurringAutoGeneratePreference,
  useRecurringRules,
  useSetRecurringRuleActive,
} from '@/services/recurring.service';
import type { RecurringRule } from '@/types/finance';

type FilterMode = 'all' | 'active' | 'paused';

export function RecurringRulesPage() {
  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const { data: rules = [], isLoading, error } = useRecurringRules();
  const { data: accounts = [] } = useAccounts();
  const { data: categories = [] } = useCategories();
  const { autoGenerate, setAutoGenerate } = useRecurringAutoGeneratePreference();

  const toggleActiveMutation = useSetRecurringRuleActive();
  const deleteMutation = useDeleteRecurringRule();

  const [filter, setFilter] = useState<FilterMode>('all');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<RecurringRule | null>(null);

  const accountMap = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts],
  );
  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const filteredRules = useMemo(() => {
    if (filter === 'active') return rules.filter((r) => r.isActive);
    if (filter === 'paused') return rules.filter((r) => !r.isActive);
    return rules;
  }, [filter, rules]);

  const activeCount = useMemo(
    () => rules.filter((r) => r.isActive).length,
    [rules],
  );

  const handleOpenCreate = () => {
    setEditingRule(null);
    setSheetOpen(true);
  };

  const handleOpenEdit = (rule: RecurringRule) => {
    setEditingRule(rule);
    setSheetOpen(true);
  };

  return (
    <div className="space-y-4">
      {/* 頂部導覽與新增按鈕 */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Link
            to="/more"
            aria-label="返回更多"
            className="rounded-xl p-2 text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div>
            <h1 className="text-base font-bold text-neutral-950 dark:text-white">
              週期性收支管理
            </h1>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              啟用中 {activeCount} 條 · 共 {rules.length} 條規則
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="inline-flex items-center gap-1 rounded-xl bg-neutral-950 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-neutral-800 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
        >
          <Plus className="h-4 w-4" />
          新增規則
        </button>
      </div>

      {/* 到期項目檢查與一鍵入帳橫幅 */}
      <DueRecurringBanner showManageLink={false} />

      {/* 開啟 App 自動寫入偏好設定 */}
      <section className="wn-card flex items-center justify-between gap-3 rounded-2xl p-4">
        <div className="min-w-0">
          <p className="text-xs font-bold text-neutral-950 dark:text-white">
            開啟 App 時自動入帳到期項目
          </p>
          <p className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
            開啟後進入首頁或記帳頁將自動寫入到期收支；關閉時則顯示提示橫幅由您一鍵確認入帳。
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={autoGenerate}
          onClick={() => setAutoGenerate(!autoGenerate)}
          className={cn(
            'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors',
            autoGenerate
              ? 'bg-neutral-950 dark:bg-white'
              : 'bg-neutral-200 dark:bg-neutral-700',
          )}
        >
          <span
            className={cn(
              'inline-block h-4.5 w-4.5 transform rounded-full bg-white transition-transform dark:bg-neutral-950',
              autoGenerate ? 'translate-x-5.5' : 'translate-x-1',
            )}
          />
        </button>
      </section>

      {/* 篩選列 */}
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-neutral-200/70 p-1 dark:bg-neutral-800">
        {(
          [
            { value: 'all', label: `全部（${rules.length}）` },
            { value: 'active', label: `啟用中（${activeCount}）` },
            {
              value: 'paused',
              label: `已停用（${rules.length - activeCount}）`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.value}
            type="button"
            onClick={() => setFilter(tab.value)}
            className={cn(
              'rounded-lg py-1.5 text-xs font-semibold transition',
              filter === tab.value
                ? 'bg-white text-neutral-950 shadow-2xs dark:bg-[#141414] dark:text-white'
                : 'text-neutral-600 dark:text-neutral-400',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          載入週期規則失敗：
          {error instanceof Error ? error.message : '請確認 Firestore 權限規則已部署'}
        </div>
      )}

      {/* 規則清單 */}
      {isLoading ? (
        <div className="space-y-2.5">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-24 animate-pulse rounded-2xl bg-neutral-200/70 dark:bg-neutral-800/70"
            />
          ))}
        </div>
      ) : filteredRules.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-neutral-300 p-8 text-center dark:border-neutral-700">
          <Repeat className="mx-auto h-7 w-7 text-neutral-400" />
          <p className="mt-2 text-sm font-semibold text-neutral-700 dark:text-neutral-200">
            {rules.length === 0 ? '尚未建立任何週期性收支規則' : '此篩選條件下無規則'}
          </p>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            適合設定房租、薪資、訂閱服務、定期保費等固定帳目。
          </p>
          {rules.length === 0 && (
            <button
              type="button"
              onClick={handleOpenCreate}
              className="mt-4 inline-flex items-center gap-1 rounded-xl bg-neutral-950 px-4 py-2 text-xs font-semibold text-white dark:bg-white dark:text-neutral-950"
            >
              <Plus className="h-3.5 w-3.5" />
              建立第一條規則
            </button>
          )}
        </div>
      ) : (
        <ul className="space-y-3">
          {filteredRules.map((rule) => {
            const acc = accountMap.get(rule.accountId);
            const cat = categoryMap.get(rule.categoryId);
            const signed =
              rule.type === 'income' ? rule.amountMinor : -rule.amountMinor;
            const dueCount = computeDueDatesForRule(rule, todayIso).length;
            const nextDate = getNextScheduledDate(rule);

            return (
              <li
                key={rule.id}
                className={cn(
                  'wn-card rounded-2xl p-4 transition',
                  !rule.isActive && 'opacity-65',
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: cat?.color ?? '#64748b' }}
                      />
                      <p className="truncate text-sm font-bold text-neutral-950 dark:text-white">
                        {rule.title}
                      </p>
                      <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-semibold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                        {describeRecurringSchedule(rule)}
                      </span>
                      {!rule.isActive && (
                        <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-[10px] font-semibold text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300">
                          已停用
                        </span>
                      )}
                      {dueCount > 0 && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                          待入帳 {dueCount} 期
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      {cat?.name ?? '未分類'} · {acc?.name ?? '未知帳戶'}
                      {rule.note ? ` · ${rule.note}` : ''}
                    </p>
                  </div>

                  <p
                    className={cn(
                      'shrink-0 text-sm font-bold tabular-nums',
                      rule.type === 'income' ? 'text-gain' : 'text-loss',
                    )}
                  >
                    {formatMinorCurrency(signed, rule.currency, {
                      showSign: true,
                    })}
                  </p>
                </div>

                {/* 排程狀態資訊 */}
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-neutral-100 pt-2.5 text-[11px] text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                  <span className="inline-flex items-center gap-1">
                    <CalendarClock className="h-3.5 w-3.5" />
                    下次：{nextDate ?? (rule.isActive ? '已到期結束' : '已暫停')}
                  </span>
                  <span>
                    上次產生：{rule.lastGeneratedDate ?? '尚未產生'}
                  </span>
                  <span>
                    期間：{rule.startDate}
                    {rule.endDate ? ` ～ ${rule.endDate}` : ' 起持續'}
                  </span>
                </div>

                {/* 操作列 */}
                <div className="mt-3 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={toggleActiveMutation.isPending}
                    onClick={() =>
                      void toggleActiveMutation.mutateAsync({
                        ruleId: rule.id,
                        isActive: !rule.isActive,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-neutral-200 px-2.5 py-1.5 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
                  >
                    {rule.isActive ? (
                      <>
                        <Pause className="h-3 w-3" />
                        停用
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3" />
                        啟用
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenEdit(rule)}
                    className="inline-flex items-center gap-1 rounded-xl border border-neutral-200 px-2.5 py-1.5 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
                  >
                    <Pencil className="h-3 w-3" />
                    編輯
                  </button>

                  <button
                    type="button"
                    disabled={deleteMutation.isPending}
                    onClick={() => void deleteMutation.mutateAsync(rule.id)}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/30"
                  >
                    <Trash2 className="h-3 w-3" />
                    刪除
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <RecurringRuleFormSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        editingRule={editingRule}
      />
    </div>
  );
}
