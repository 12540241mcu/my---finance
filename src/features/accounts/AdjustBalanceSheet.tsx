import { useEffect, useState, type FormEvent } from 'react';
import { ModalSheet } from '@/components/ui/ModalSheet';
import { formatMinorCurrency, majorToMinor, minorToMajor } from '@/domain/money';
import { getTodayIsoDate } from '@/lib/date';
import type { Account, MinorUnit } from '@/types/finance';

interface AdjustBalanceSheetProps {
  account: Account | null;
  currentBalanceMinor: MinorUnit;
  onClose: () => void;
  onConfirm: (payload: {
    targetBalanceMinor: MinorUnit;
    date: string;
    note: string;
  }) => Promise<void>;
  isSubmitting: boolean;
}

export function AdjustBalanceSheet({
  account,
  currentBalanceMinor,
  onClose,
  onConfirm,
  isSubmitting,
}: AdjustBalanceSheetProps) {
  const [targetText, setTargetText] = useState('');
  const [date, setDate] = useState(getTodayIsoDate);
  const [note, setNote] = useState('餘額對帳調整');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!account) return;
    setTargetText(String(minorToMajor(currentBalanceMinor, account.currency)));
    setDate(getTodayIsoDate());
    setNote('餘額對帳調整');
    setError(null);
  }, [account, currentBalanceMinor]);

  if (!account) return null;

  const parsedTarget = Number(targetText.trim());
  const previewDeltaMinor = Number.isFinite(parsedTarget)
    ? majorToMinor(parsedTarget, account.currency) - currentBalanceMinor
    : null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!Number.isFinite(parsedTarget)) {
      setError('請輸入有效的實際餘額');
      return;
    }
    const targetMinor = majorToMinor(parsedTarget, account.currency);
    if (targetMinor === currentBalanceMinor) {
      setError('輸入的餘額與目前計算餘額相同，無需調整');
      return;
    }
    try {
      await onConfirm({
        targetBalanceMinor: targetMinor,
        date,
        note: note.trim() || '餘額對帳調整',
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '餘額調整失敗');
    }
  };

  return (
    <ModalSheet
      open={Boolean(account)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`餘額調整｜${account.name}`}
      description="將新增一筆「餘額調整」交易修正差額（不計入月收支並完整保留紀錄）"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="rounded-xl bg-neutral-100 px-3.5 py-3 text-xs dark:bg-neutral-800/80">
          <div className="flex justify-between">
            <span className="text-neutral-500 dark:text-neutral-400">系統目前計算餘額</span>
            <span className="font-semibold text-neutral-900 dark:text-white">
              {formatMinorCurrency(currentBalanceMinor, account.currency)}
            </span>
          </div>
          {previewDeltaMinor !== null && previewDeltaMinor !== 0 && (
            <div className="mt-1.5 flex justify-between border-t border-neutral-200 pt-1.5 dark:border-neutral-700">
              <span className="text-neutral-500 dark:text-neutral-400">將寫入調整差額</span>
              <span className="font-semibold text-neutral-900 dark:text-white">
                {formatMinorCurrency(previewDeltaMinor, account.currency, { showSign: true })}
              </span>
            </div>
          )}
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
            核對後的實際餘額（{account.currency}）
          </span>
          <input
            type="number"
            inputMode="decimal"
            step={account.currency === 'TWD' || account.currency === 'JPY' ? '1' : '0.01'}
            value={targetText}
            onChange={(e) => setTargetText(e.target.value)}
            className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-base font-semibold outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
            required
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              對帳日期
            </span>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
              required
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              備註
            </span>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={200}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
            />
          </label>
        </div>

        <div className="flex gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-neutral-200 py-2.5 text-sm font-medium text-neutral-700 dark:border-neutral-700 dark:text-neutral-200"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex-1 rounded-xl bg-neutral-950 py-2.5 text-sm font-semibold text-white disabled:opacity-60 dark:bg-white dark:text-neutral-950"
          >
            {isSubmitting ? '寫入中...' : '確認調整'}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}
