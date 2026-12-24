import { useEffect, useState, type FormEvent } from 'react';
import { ModalSheet } from '@/components/ui/ModalSheet';
import { majorToMinor, minorToMajor } from '@/domain/money';
import {
  ASSET_CLASS_OPTIONS,
  CURRENCY_OPTIONS,
  HORIZON_OPTIONS,
} from '@/features/accounts/accountConstants';
import { getTodayIsoDate } from '@/lib/date';
import type { ManualAssetFormInput } from '@/services/assets.service';
import type {
  AssetClass,
  AssetHorizon,
  CurrencyCode,
  ManualAsset,
} from '@/types/finance';

interface ManualAssetFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingAsset: ManualAsset | null;
  onSubmit: (input: ManualAssetFormInput) => Promise<void>;
  isSubmitting: boolean;
}

export function ManualAssetFormSheet({
  open,
  onOpenChange,
  editingAsset,
  onSubmit,
  isSubmitting,
}: ManualAssetFormSheetProps) {
  const [name, setName] = useState('');
  const [assetClass, setAssetClass] = useState<AssetClass>('other');
  const [currency, setCurrency] = useState<CurrencyCode>('TWD');
  const [valuationText, setValuationText] = useState('');
  const [valuationDate, setValuationDate] = useState(getTodayIsoDate);
  const [horizon, setHorizon] = useState<AssetHorizon>('long');
  const [includeInNetWorth, setIncludeInNetWorth] = useState(true);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingAsset) {
      setName(editingAsset.name);
      setAssetClass(editingAsset.assetClass);
      setCurrency(editingAsset.currency);
      setValuationText(
        String(minorToMajor(editingAsset.valuationMinor, editingAsset.currency)),
      );
      setValuationDate(editingAsset.valuationDate);
      setHorizon(editingAsset.horizon);
      setIncludeInNetWorth(editingAsset.includeInNetWorth);
      setNote(editingAsset.note ?? '');
    } else {
      setName('');
      setAssetClass('other');
      setCurrency('TWD');
      setValuationText('');
      setValuationDate(getTodayIsoDate());
      setHorizon('long');
      setIncludeInNetWorth(true);
      setNote('');
    }
  }, [editingAsset, open]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmed = name.trim();
    if (!trimmed) {
      setError('請輸入資產名稱');
      return;
    }

    const parsedVal = Number(valuationText.trim());
    if (!Number.isFinite(parsedVal) || parsedVal < 0) {
      setError('估值金額必須為大於等於 0 的數字');
      return;
    }

    try {
      await onSubmit({
        name: trimmed,
        assetClass,
        currency,
        valuationMinor: majorToMinor(parsedVal, currency),
        valuationDate,
        horizon,
        includeInNetWorth,
        note: note.trim() || null,
      });
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '儲存手動估值資產失敗');
    }
  };

  return (
    <ModalSheet
      open={open}
      onOpenChange={onOpenChange}
      title={editingAsset ? '編輯手動估值資產' : '新增手動估值資產'}
      description="適合無公開即時報價的資產（如儲蓄險解約金、不動產、未上市股、勞退自提）"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </div>
        )}

        <label className="block space-y-1">
          <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
            資產名稱 *
          </span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            placeholder="例如：美元儲蓄險保單現值、定存單"
            className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
            required
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              資產類別
            </span>
            <select
              value={assetClass}
              onChange={(e) => setAssetClass(e.target.value as AssetClass)}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none dark:border-neutral-700 dark:bg-neutral-800"
            >
              {ASSET_CLASS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              幣別
            </span>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none dark:border-neutral-700 dark:bg-neutral-800"
            >
              {CURRENCY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              最新估值（{currency}）*
            </span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step={currency === 'TWD' || currency === 'JPY' ? '1' : '0.01'}
              value={valuationText}
              onChange={(e) => setValuationText(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
              required
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              估值基準日
            </span>
            <input
              type="date"
              value={valuationDate}
              onChange={(e) => setValuationDate(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
              required
            />
          </label>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {HORIZON_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setHorizon(opt.value)}
              className={
                horizon === opt.value
                  ? 'rounded-xl bg-neutral-950 py-2 text-xs font-semibold text-white dark:bg-white dark:text-neutral-950'
                  : 'rounded-xl border border-neutral-200 py-2 text-xs font-medium text-neutral-600 dark:border-neutral-700 dark:text-neutral-300'
              }
            >
              {opt.label}
            </button>
          ))}
        </div>

        <label className="flex items-center justify-between rounded-xl border border-neutral-200 px-3.5 py-2.5 dark:border-neutral-800">
          <span className="text-sm font-medium text-neutral-900 dark:text-white">
            計入總淨資產
          </span>
          <input
            type="checkbox"
            checked={includeInNetWorth}
            onChange={(e) => setIncludeInNetWorth(e.target.checked)}
            className="h-4 w-4 accent-neutral-950 dark:accent-white"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
            備註（選填）
          </span>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none dark:border-neutral-700 dark:bg-neutral-800"
          />
        </label>

        <div className="flex gap-2 pt-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="flex-1 rounded-xl border border-neutral-200 py-2.5 text-sm font-medium text-neutral-700 dark:border-neutral-700 dark:text-neutral-200"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex-1 rounded-xl bg-neutral-950 py-2.5 text-sm font-semibold text-white disabled:opacity-60 dark:bg-white dark:text-neutral-950"
          >
            {isSubmitting ? '儲存中...' : '儲存資產'}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}
