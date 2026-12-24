import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { ChevronDown, ChevronUp, Trash2 } from 'lucide-react';
import { ModalSheet } from '@/components/ui/ModalSheet';
import { cn } from '@/components/ui/cn';
import { majorToMinor, minorToMajor } from '@/domain/money';
import { useAuth } from '@/features/auth/AuthContext';
import { getTodayIsoDate } from '@/lib/date';
import { useAccounts } from '@/services/accounts.service';
import { useCategories } from '@/services/categories.service';
import {
  useCreateTransaction,
  useDeleteTransaction,
  useUpdateTransaction,
  type TransactionWriteInput,
} from '@/services/transactions.service';
import type { Transaction, TransactionType } from '@/types/finance';

const TX_TYPE_TABS: Array<{ value: TransactionType; label: string }> = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
  { value: 'transfer', label: '轉帳' },
  { value: 'adjust', label: '調整' },
];

interface QuickTransactionSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingTransaction?: Transaction | null;
}

export function QuickTransactionSheet({
  open,
  onOpenChange,
  editingTransaction = null,
}: QuickTransactionSheetProps) {
  const { settings, patchSettings } = useAuth();
  const { data: accounts = [] } = useAccounts();
  const { data: categories = [] } = useCategories();

  const createMutation = useCreateTransaction();
  const updateMutation = useUpdateTransaction();
  const deleteMutation = useDeleteTransaction();

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived),
    [accounts],
  );

  const [type, setType] = useState<TransactionType>('expense');
  const [amountText, setAmountText] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [toAmountText, setToAmountText] = useState('');
  const [feeText, setFeeText] = useState('');
  const [date, setDate] = useState(getTodayIsoDate);
  const [note, setNote] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const amountInputRef = useRef<HTMLInputElement>(null);

  const availableCategories = useMemo(() => {
    if (type !== 'expense' && type !== 'income') return [];
    return categories
      .filter((c) => c.kind === type && (!c.isArchived || c.id === categoryId))
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [categories, categoryId, type]);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === accountId) ?? activeAccounts[0] ?? null,
    [accountId, accounts, activeAccounts],
  );

  const selectedToAccount = useMemo(
    () => accounts.find((a) => a.id === toAccountId) ?? null,
    [accounts, toAccountId],
  );

  const isCrossCurrencyTransfer =
    type === 'transfer' &&
    selectedAccount !== null &&
    selectedToAccount !== null &&
    selectedAccount.currency !== selectedToAccount.currency;

  // 開啟表單時初始化預設值（日期預設今天、帳戶預設上次使用、備註標籤預設收合）
  useEffect(() => {
    if (!open) return;
    setFormError(null);

    if (editingTransaction) {
      setType(editingTransaction.type);
      setAmountText(
        String(
          minorToMajor(editingTransaction.amountMinor, editingTransaction.currency),
        ),
      );
      setAccountId(editingTransaction.accountId);
      setDate(editingTransaction.date);
      setNote(editingTransaction.note ?? '');
      setTagsText((editingTransaction.tags ?? []).join(', '));
      setShowAdvanced(
        Boolean(editingTransaction.note || (editingTransaction.tags?.length ?? 0) > 0),
      );

      if (editingTransaction.type === 'expense' || editingTransaction.type === 'income') {
        setCategoryId(editingTransaction.categoryId);
        setToAccountId('');
        setToAmountText('');
        setFeeText('');
      } else if (editingTransaction.type === 'transfer') {
        setCategoryId('');
        setToAccountId(editingTransaction.toAccountId);
        const destAcc = accounts.find((a) => a.id === editingTransaction.toAccountId);
        setToAmountText(
          editingTransaction.toAmountMinor != null && destAcc
            ? String(minorToMajor(editingTransaction.toAmountMinor, destAcc.currency))
            : '',
        );
        setFeeText(
          editingTransaction.feeMinor != null
            ? String(minorToMajor(editingTransaction.feeMinor, editingTransaction.currency))
            : '',
        );
      } else {
        setCategoryId('');
        setToAccountId('');
        setToAmountText('');
        setFeeText('');
      }
      return;
    }

    // 新增模式：10 秒快速記帳預設
    setType('expense');
    setAmountText('');
    setCategoryId('');
    const preferredAccount =
      activeAccounts.find((a) => a.id === settings.lastUsedAccountId) ??
      activeAccounts[0];
    setAccountId(preferredAccount?.id ?? '');
    const secondAccount = activeAccounts.find((a) => a.id !== preferredAccount?.id);
    setToAccountId(secondAccount?.id ?? '');
    setToAmountText('');
    setFeeText('');
    setDate(getTodayIsoDate());
    setNote('');
    setTagsText('');
    setShowAdvanced(false);

    // 自動聚焦金額欄位，讓手機直接彈出數字鍵盤
    requestAnimationFrame(() => {
      amountInputRef.current?.focus();
    });
  }, [accounts, activeAccounts, editingTransaction, open, settings.lastUsedAccountId]);

  const handleTypeSwitch = (nextType: TransactionType) => {
    setType(nextType);
    setFormError(null);
    if (nextType === 'expense' || nextType === 'income') {
      setCategoryId('');
    }
    if (nextType === 'transfer' && (!toAccountId || toAccountId === accountId)) {
      const other = activeAccounts.find((a) => a.id !== accountId);
      setToAccountId(other?.id ?? '');
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    if (!selectedAccount) {
      setFormError('請先至「資產」頁建立至少一個帳戶');
      return;
    }

    const parsedAmount = Number(amountText.trim());
    if (!Number.isFinite(parsedAmount) || parsedAmount === 0) {
      setFormError('請輸入有效金額');
      return;
    }
    if (type !== 'adjust' && parsedAmount < 0) {
      setFormError('金額必須大於 0');
      return;
    }

    const amountMinor = majorToMinor(parsedAmount, selectedAccount.currency);
    if (amountMinor === 0) {
      setFormError('金額不可為 0');
      return;
    }

    const tags = tagsText
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);

    let payload: TransactionWriteInput;

    if (type === 'expense' || type === 'income') {
      if (!categoryId) {
        setFormError('請選擇一個類別');
        return;
      }
      payload = {
        type,
        amountMinor,
        currency: selectedAccount.currency,
        accountId: selectedAccount.id,
        categoryId,
        date,
        note: note.trim() || null,
        tags,
      };
    } else if (type === 'transfer') {
      if (!toAccountId || toAccountId === selectedAccount.id) {
        setFormError('請選擇不同的轉入帳戶');
        return;
      }

      let toAmountMinor: number | null = null;
      if (isCrossCurrencyTransfer && selectedToAccount) {
        const parsedTo = Number(toAmountText.trim());
        if (!Number.isFinite(parsedTo) || parsedTo <= 0) {
          setFormError(`跨幣別轉帳請輸入轉入金額（${selectedToAccount.currency}）`);
          return;
        }
        toAmountMinor = majorToMinor(parsedTo, selectedToAccount.currency);
      }

      const parsedFee = feeText.trim() ? Number(feeText.trim()) : 0;
      if (!Number.isFinite(parsedFee) || parsedFee < 0) {
        setFormError('手續費不可為負數');
        return;
      }
      const feeMinor = parsedFee > 0 ? majorToMinor(parsedFee, selectedAccount.currency) : null;

      payload = {
        type: 'transfer',
        amountMinor,
        currency: selectedAccount.currency,
        accountId: selectedAccount.id,
        toAccountId,
        toAmountMinor,
        feeMinor,
        date,
        note: note.trim() || null,
        tags,
      };
    } else {
      payload = {
        type: 'adjust',
        amountMinor,
        currency: selectedAccount.currency,
        accountId: selectedAccount.id,
        date,
        note: note.trim() || '餘額調整',
        tags,
      };
    }

    try {
      if (editingTransaction) {
        await updateMutation.mutateAsync({ txId: editingTransaction.id, input: payload });
      } else {
        await createMutation.mutateAsync(payload);
        // 記住上次使用的帳戶（不阻擋離線記帳關閉視窗）
        if (settings.lastUsedAccountId !== selectedAccount.id) {
          void patchSettings({ lastUsedAccountId: selectedAccount.id }).catch(() => {
            // 離線狀態下略過設定同步錯誤
          });
        }
      }
      onOpenChange(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '儲存交易失敗');
    }
  };

  const handleDelete = async () => {
    if (!editingTransaction) return;
    setFormError(null);
    try {
      await deleteMutation.mutateAsync(editingTransaction.id);
      onOpenChange(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '刪除交易失敗');
    }
  };

  const isBusy =
    createMutation.isPending || updateMutation.isPending || deleteMutation.isPending;

  return (
    <ModalSheet
      open={open}
      onOpenChange={onOpenChange}
      title={editingTransaction ? '編輯交易紀錄' : '快速記帳'}
      description={
        editingTransaction
          ? '修改後將自動重算帳戶餘額與月報'
          : '必填僅金額與類別，日期預設今日、帳戶預設上次使用'
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* 交易類型切換（編輯模式鎖定類型以保持結構單純） */}
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          {TX_TYPE_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              disabled={Boolean(editingTransaction) && editingTransaction?.type !== tab.value}
              onClick={() => handleTypeSwitch(tab.value)}
              className={cn(
                'rounded-lg py-1.5 text-xs font-semibold transition disabled:opacity-35',
                type === tab.value
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {formError && (
          <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
            {formError}
          </div>
        )}

        {/* 金額輸入區 */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-800/60">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>
              {type === 'adjust'
                ? '調整差額（正數調增、負數調減）'
                : type === 'transfer'
                  ? '轉出金額'
                  : '金額 *'}
            </span>
            <span className="font-semibold">{selectedAccount?.currency ?? 'TWD'}</span>
          </div>
          <input
            ref={amountInputRef}
            type="number"
            inputMode="decimal"
            step={
              selectedAccount?.currency === 'TWD' || selectedAccount?.currency === 'JPY'
                ? '1'
                : '0.01'
            }
            placeholder="0"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            className="mt-1 w-full bg-transparent text-3xl font-bold tabular-nums text-slate-900 outline-none placeholder:text-slate-300 dark:text-white dark:placeholder:text-slate-600"
            required
          />
        </div>

        {/* 支出／收入：單手大按鈕類別格線 */}
        {(type === 'expense' || type === 'income') && (
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              類別 *
            </span>
            <div className="grid grid-cols-4 gap-2">
              {availableCategories.map((cat) => {
                const selected = categoryId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryId(cat.id)}
                    className={cn(
                      'flex flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-xs font-medium transition active:scale-95',
                      selected
                        ? 'border-sky-600 bg-sky-50 text-sky-900 ring-1 ring-sky-600 dark:border-sky-400 dark:bg-sky-950/60 dark:text-sky-200'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200',
                    )}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: cat.color ?? '#64748b' }}
                    />
                    <span className="w-full truncate text-center">{cat.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 轉帳：轉出／轉入帳戶 */}
        {type === 'transfer' && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  轉出帳戶
                </span>
                <select
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-800"
                >
                  {activeAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.currency})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  轉入帳戶
                </span>
                <select
                  value={toAccountId}
                  onChange={(e) => setToAccountId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="">請選擇帳戶</option>
                  {activeAccounts
                    .filter((acc) => acc.id !== accountId)
                    .map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({acc.currency})
                      </option>
                    ))}
                </select>
              </label>
            </div>

            {isCrossCurrencyTransfer && selectedToAccount && (
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  實際轉入金額（{selectedToAccount.currency}）*
                </span>
                <input
                  type="number"
                  inputMode="decimal"
                  step={
                    selectedToAccount.currency === 'TWD' ||
                    selectedToAccount.currency === 'JPY'
                      ? '1'
                      : '0.01'
                  }
                  value={toAmountText}
                  onChange={(e) => setToAmountText(e.target.value)}
                  placeholder={`輸入入帳的 ${selectedToAccount.currency} 金額`}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-800"
                  required
                />
              </label>
            )}
          </div>
        )}

        {/* 預設帳戶與日期精簡列（非轉帳時顯示，免點開即可看見預設值並快速切換） */}
        <div className="grid grid-cols-2 gap-2.5">
          {type !== 'transfer' && (
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">帳戶</span>
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-800"
              >
                {activeAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({acc.currency})
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className={cn('block space-y-1', type === 'transfer' && 'col-span-2')}>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">日期</span>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-800"
              required
            />
          </label>
        </div>

        {/* 備註、標籤預設收合（符合 PRD 快速記帳原則） */}
        <div className="rounded-xl border border-slate-200/90 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-medium text-slate-600 dark:text-slate-300"
          >
            <span>
              備註與標籤{type === 'transfer' ? '／手續費' : ''}（選填）
            </span>
            {showAdvanced ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>

          {showAdvanced && (
            <div className="space-y-3 border-t border-slate-100 px-3.5 py-3 dark:border-slate-800">
              {type === 'transfer' && (
                <label className="block space-y-1">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    轉帳手續費（{selectedAccount?.currency ?? 'TWD'}，由轉出帳戶扣除）
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step={selectedAccount?.currency === 'TWD' ? '1' : '0.01'}
                    value={feeText}
                    onChange={(e) => setFeeText(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
              )}

              <label className="block space-y-1">
                <span className="text-xs text-slate-500 dark:text-slate-400">備註</span>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={500}
                  placeholder="例如：午餐便當、捷運儲值"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-800"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  標籤（以逗號或空白分隔，最多 10 個）
                </span>
                <input
                  type="text"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="例如：固定支出, 聚餐"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
            </div>
          )}
        </div>

        {/* 底部操作列 */}
        <div className="flex items-center gap-2 pt-1">
          {editingTransaction && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleDelete()}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-rose-200 px-3.5 py-3 text-sm font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-60 dark:border-rose-900 dark:text-rose-400 dark:hover:bg-rose-950/50"
            >
              <Trash2 className="h-4 w-4" />
              刪除
            </button>
          )}
          <button
            type="submit"
            disabled={isBusy}
            className="flex-1 rounded-xl bg-slate-900 py-3 text-sm font-bold text-white shadow-xs transition active:scale-[0.99] disabled:opacity-60 dark:bg-sky-500 dark:text-slate-950"
          >
            {isBusy ? '儲存中...' : editingTransaction ? '儲存修改' : '儲存記帳'}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}
