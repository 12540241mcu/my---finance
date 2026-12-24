import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { ModalSheet } from '@/components/ui/ModalSheet';
import { cn } from '@/components/ui/cn';
import { majorToMinor, minorToMajor } from '@/domain/money';
import { WEEKDAY_OPTIONS } from '@/domain/recurring';
import { getTodayIsoDate } from '@/lib/date';
import { useAccounts } from '@/services/accounts.service';
import { useCategories } from '@/services/categories.service';
import {
  useCreateRecurringRule,
  useDeleteRecurringRule,
  useUpdateRecurringRule,
} from '@/services/recurring.service';
import type {
  RecurringFrequency,
  RecurringRule,
  Weekday,
} from '@/types/finance';

interface RecurringRuleFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingRule?: RecurringRule | null;
}

const DAY_OF_MONTH_OPTIONS = Array.from({ length: 31 }, (_, i) => i + 1);

export function RecurringRuleFormSheet({
  open,
  onOpenChange,
  editingRule = null,
}: RecurringRuleFormSheetProps) {
  const { data: accounts = [] } = useAccounts();
  const { data: categories = [] } = useCategories();

  const createMutation = useCreateRecurringRule();
  const updateMutation = useUpdateRecurringRule();
  const deleteMutation = useDeleteRecurringRule();

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived || a.id === editingRule?.accountId),
    [accounts, editingRule?.accountId],
  );

  const [type, setType] = useState<'expense' | 'income'>('expense');
  const [title, setTitle] = useState('');
  const [amountText, setAmountText] = useState('');
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [frequency, setFrequency] = useState<RecurringFrequency>('monthly');
  const [dayOfMonth, setDayOfMonth] = useState<number>(1);
  const [dayOfWeek, setDayOfWeek] = useState<Weekday>(1);
  const [startDate, setStartDate] = useState(getTodayIsoDate);
  const [endDate, setEndDate] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === accountId) ?? activeAccounts[0] ?? null,
    [accountId, accounts, activeAccounts],
  );

  const availableCategories = useMemo(
    () =>
      categories
        .filter(
          (c) => c.kind === type && (!c.isArchived || c.id === categoryId),
        )
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [categories, categoryId, type],
  );

  useEffect(() => {
    if (!open) return;
    setFormError(null);

    if (editingRule) {
      setType(editingRule.type);
      setTitle(editingRule.title);
      setAmountText(
        String(minorToMajor(editingRule.amountMinor, editingRule.currency)),
      );
      setAccountId(editingRule.accountId);
      setCategoryId(editingRule.categoryId);
      setFrequency(editingRule.frequency);
      setDayOfMonth(editingRule.dayOfMonth ?? 1);
      setDayOfWeek(editingRule.dayOfWeek ?? 1);
      setStartDate(editingRule.startDate);
      setEndDate(editingRule.endDate ?? '');
      setIsActive(editingRule.isActive);
      setNote(editingRule.note ?? '');
      return;
    }

    const today = getTodayIsoDate();
    const todayDay = Number(today.slice(8, 10)) || 1;
    setType('expense');
    setTitle('');
    setAmountText('');
    setAccountId(activeAccounts[0]?.id ?? '');
    setCategoryId('');
    setFrequency('monthly');
    setDayOfMonth(todayDay);
    setDayOfWeek(1);
    setStartDate(today);
    setEndDate('');
    setIsActive(true);
    setNote('');
  }, [activeAccounts, editingRule, open]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!selectedAccount) {
      setFormError('請先至「資產」頁建立至少一個帳戶');
      return;
    }

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError('請輸入項目名稱（例如：房租、薪資、Netflix）');
      return;
    }

    const parsedAmount = Number(amountText.trim());
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError('請輸入大於 0 的有效金額');
      return;
    }

    const amountMinor = majorToMinor(parsedAmount, selectedAccount.currency);
    if (amountMinor <= 0) {
      setFormError('金額必須大於 0');
      return;
    }

    if (!categoryId) {
      setFormError('請選擇一個收支分類');
      return;
    }

    if (endDate && endDate < startDate) {
      setFormError('結束日不可早於起始日');
      return;
    }

    const input = {
      title: trimmedTitle,
      type,
      amountMinor,
      currency: selectedAccount.currency,
      categoryId,
      accountId: selectedAccount.id,
      frequency,
      dayOfMonth: frequency === 'monthly' ? dayOfMonth : null,
      dayOfWeek: frequency === 'weekly' ? dayOfWeek : null,
      startDate,
      endDate: endDate || null,
      isActive,
      note: note.trim() || null,
    };

    try {
      if (editingRule) {
        await updateMutation.mutateAsync({ ruleId: editingRule.id, input });
      } else {
        await createMutation.mutateAsync(input);
      }
      onOpenChange(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '儲存週期規則失敗');
    }
  };

  const handleDelete = async () => {
    if (!editingRule) return;
    setFormError(null);
    try {
      await deleteMutation.mutateAsync(editingRule.id);
      onOpenChange(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '刪除規則失敗');
    }
  };

  const isBusy =
    createMutation.isPending ||
    updateMutation.isPending ||
    deleteMutation.isPending;

  return (
    <ModalSheet
      open={open}
      onOpenChange={onOpenChange}
      title={editingRule ? '編輯週期性收支' : '新增週期性收支'}
      description="到期時可一鍵或自動寫入記帳交易，並記錄上次產生日期避免重複入帳。"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* 類型切換 */}
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-neutral-100 p-1 dark:bg-neutral-800">
          {(
            [
              { value: 'expense', label: '固定支出' },
              { value: 'income', label: '固定收入' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => {
                setType(tab.value);
                setCategoryId('');
              }}
              className={cn(
                'rounded-lg py-1.5 text-xs font-semibold transition',
                type === tab.value
                  ? 'bg-white text-neutral-950 shadow-2xs dark:bg-[#141414] dark:text-white'
                  : 'text-neutral-500 dark:text-neutral-400',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {formError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
            {formError}
          </div>
        )}

        {/* 名稱與金額 */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              項目名稱 *
            </span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={80}
              placeholder={type === 'expense' ? '例如：房租、Netflix' : '例如：每月薪資'}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-950 dark:border-neutral-700 dark:bg-neutral-800 dark:focus:border-white"
              required
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              金額（{selectedAccount?.currency ?? 'TWD'}）*
            </span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step={
                selectedAccount?.currency === 'TWD' ||
                selectedAccount?.currency === 'JPY'
                  ? '1'
                  : '0.01'
              }
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              placeholder="0"
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-semibold tabular-nums outline-none focus:border-neutral-950 dark:border-neutral-700 dark:bg-neutral-800 dark:focus:border-white"
              required
            />
          </label>
        </div>

        {/* 帳戶與分類 */}
        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              帳戶 *
            </span>
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs font-medium outline-none focus:border-neutral-950 dark:border-neutral-700 dark:bg-neutral-800 dark:focus:border-white"
              required
            >
              {activeAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} ({acc.currency})
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              收支分類 *
            </span>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs font-medium outline-none focus:border-neutral-950 dark:border-neutral-700 dark:bg-neutral-800 dark:focus:border-white"
              required
            >
              <option value="">請選擇分類</option>
              {availableCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* 頻率與扣款日／星期 */}
        <div className="space-y-2.5 rounded-xl border border-neutral-200/80 bg-neutral-50/70 p-3 dark:border-neutral-800 dark:bg-neutral-900/50">
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { value: 'monthly', label: '每月固定日' },
                { value: 'weekly', label: '每週固定星期' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setFrequency(opt.value)}
                className={cn(
                  'rounded-lg py-1.5 text-xs font-semibold transition',
                  frequency === opt.value
                    ? 'bg-neutral-950 text-white dark:bg-white dark:text-neutral-950'
                    : 'border border-neutral-200 bg-white text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {frequency === 'monthly' ? (
            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
                每月扣款／入帳日
              </span>
              <select
                value={dayOfMonth}
                onChange={(e) => setDayOfMonth(Number(e.target.value))}
                className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-neutral-950 dark:border-neutral-700 dark:bg-neutral-800 dark:focus:border-white"
              >
                {DAY_OF_MONTH_OPTIONS.map((day) => (
                  <option key={day} value={day}>
                    每月 {day} 日
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                若遇到 2 月或小月無該日期，系統將自動以該月最後一天入帳。
              </p>
            </label>
          ) : (
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
                每週扣款／入帳星期
              </span>
              <div className="grid grid-cols-7 gap-1">
                {WEEKDAY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setDayOfWeek(opt.value)}
                    className={cn(
                      'rounded-lg py-1.5 text-[11px] font-semibold transition',
                      dayOfWeek === opt.value
                        ? 'bg-neutral-950 text-white dark:bg-white dark:text-neutral-950'
                        : 'border border-neutral-200 bg-white text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300',
                    )}
                  >
                    {opt.label.replace('週', '')}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 起始日與結束日 */}
        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              起始日 *
            </span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 bg-white px-2.5 py-2 text-xs font-medium outline-none focus:border-neutral-950 dark:border-neutral-700 dark:bg-neutral-800 dark:focus:border-white"
              required
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              結束日（選填）
            </span>
            <input
              type="date"
              value={endDate}
              min={startDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 bg-white px-2.5 py-2 text-xs font-medium outline-none focus:border-neutral-950 dark:border-neutral-700 dark:bg-neutral-800 dark:focus:border-white"
            />
          </label>
        </div>

        {/* 備註 */}
        <label className="block space-y-1">
          <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
            備註（選填）
          </span>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            placeholder="例如：信用卡自動扣款"
            className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-950 dark:border-neutral-700 dark:bg-neutral-800 dark:focus:border-white"
          />
        </label>

        {/* 是否啟用 */}
        <label className="flex cursor-pointer items-center justify-between rounded-xl border border-neutral-200/80 px-3.5 py-2.5 text-xs dark:border-neutral-800">
          <span className="font-semibold text-neutral-800 dark:text-neutral-200">
            啟用此週期規則
          </span>
          <input
            type="checkbox"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
            className="h-4 w-4 rounded border-neutral-300 accent-neutral-950 dark:accent-white"
          />
        </label>

        {/* 底部操作列 */}
        <div className="flex items-center gap-2 pt-1">
          {editingRule && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleDelete()}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900 dark:text-rose-400 dark:hover:bg-rose-950/40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              刪除
            </button>
          )}
          <button
            type="submit"
            disabled={isBusy}
            className="flex-1 rounded-xl bg-neutral-950 py-2.5 text-sm font-bold text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
          >
            {isBusy ? '儲存中...' : editingRule ? '儲存修改' : '建立週期規則'}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}
