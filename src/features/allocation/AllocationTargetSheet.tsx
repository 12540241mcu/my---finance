import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ModalSheet } from '@/components/ui/ModalSheet';
import {
  DEFAULT_REBALANCE_THRESHOLD_BPS,
  TARGET_TOTAL_BPS,
  validateAllocationTargets,
} from '@/domain/allocation';
import { ASSET_CLASS_OPTIONS } from '@/features/accounts/accountConstants';
import type {
  AllocationTargetDoc,
  AllocationTargetItem,
  AssetClass,
} from '@/types/finance';

interface EditableRow {
  assetClass: AssetClass;
  label: string;
  /** 百分比文字（如 "60" 或 "33.3"），儲存前轉整數 bps */
  percentText: string;
}

const DEFAULT_TEMPLATE: EditableRow[] = [
  { assetClass: 'tw_equity', label: '台股', percentText: '40' },
  { assetClass: 'etf', label: 'ETF', percentText: '30' },
  { assetClass: 'bond', label: '債券', percentText: '15' },
  { assetClass: 'cash', label: '現金與存款', percentText: '15' },
];

interface AllocationTargetSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingTarget: AllocationTargetDoc | null;
  onSave: (payload: {
    items: AllocationTargetItem[];
    rebalanceThresholdBps: number;
  }) => Promise<void>;
  isSaving: boolean;
}

export function AllocationTargetSheet({
  open,
  onOpenChange,
  existingTarget,
  onSave,
  isSaving,
}: AllocationTargetSheetProps) {
  const [rows, setRows] = useState<EditableRow[]>(DEFAULT_TEMPLATE);
  const [thresholdPctText, setThresholdPctText] = useState('5');
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSubmitError(null);
    if (existingTarget && existingTarget.items.length > 0) {
      setRows(
        existingTarget.items.map((item) => ({
          assetClass: item.assetClass,
          label: item.label,
          percentText: String(item.targetBps / 100),
        })),
      );
      setThresholdPctText(String(existingTarget.rebalanceThresholdBps / 100));
    } else {
      setRows(DEFAULT_TEMPLATE);
      setThresholdPctText(String(DEFAULT_REBALANCE_THRESHOLD_BPS / 100));
    }
  }, [existingTarget, open]);

  const parsedItems = useMemo<AllocationTargetItem[]>(
    () =>
      rows.map((r) => {
        const pct = Number(r.percentText.trim());
        const bps = Number.isFinite(pct) ? Math.round(pct * 100) : -1;
        return {
          assetClass: r.assetClass,
          label: r.label,
          targetBps: bps,
        };
      }),
    [rows],
  );

  const validation = useMemo(
    () => validateAllocationTargets(parsedItems),
    [parsedItems],
  );

  const usedClasses = new Set(rows.map((r) => r.assetClass));
  const unusedOptions = ASSET_CLASS_OPTIONS.filter(
    (opt) => !usedClasses.has(opt.value),
  );

  const handleAddRow = () => {
    const next = unusedOptions[0];
    if (!next) return;
    setRows((prev) => [
      ...prev,
      { assetClass: next.value, label: next.label, percentText: '0' },
    ]);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!validation.valid) {
      setSubmitError(validation.error ?? '目標配置總和必須為 100%');
      return;
    }

    const thresholdPct = Number(thresholdPctText.trim());
    if (!Number.isFinite(thresholdPct) || thresholdPct < 0.5 || thresholdPct > 50) {
      setSubmitError('偏離提醒門檻需介於 0.5% 至 50% 之間');
      return;
    }

    try {
      await onSave({
        items: parsedItems,
        rebalanceThresholdBps: Math.round(thresholdPct * 100),
      });
      onOpenChange(false);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : '儲存資產配置失敗');
    }
  };

  const diffBps = TARGET_TOTAL_BPS - validation.totalBps;
  const remainingLabel =
    diffBps > 0
      ? `尚差 ${(diffBps / 100).toFixed(1)}%（需為 100%）`
      : `超出 ${(Math.abs(diffBps) / 100).toFixed(1)}%（需為 100%）`;

  return (
    <ModalSheet
      open={open}
      onOpenChange={onOpenChange}
      title="設定目標資產配置"
      description="各項目標比例加總必須恰好等於 100%，系統才會允許儲存"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* 即時總和檢核條 */}
        <div
          className={
            validation.valid
              ? 'flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200'
              : 'flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200'
          }
        >
          <span className="font-semibold">
            目前總和：{(validation.totalBps / 100).toFixed(1)}%
          </span>
          <span>
            {validation.valid ? '已達 100%，可儲存' : remainingLabel}
          </span>
        </div>

        {submitError && (
          <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
            {submitError}
          </div>
        )}

        <div className="space-y-2.5">
          {rows.map((row, idx) => (
            <div key={row.assetClass} className="flex items-center gap-2">
              <select
                value={row.assetClass}
                onChange={(e) => {
                  const nextClass = e.target.value as AssetClass;
                  const opt = ASSET_CLASS_OPTIONS.find((o) => o.value === nextClass);
                  setRows((prev) =>
                    prev.map((item, i) =>
                      i === idx
                        ? {
                            ...item,
                            assetClass: nextClass,
                            label: opt?.label ?? nextClass,
                          }
                        : item,
                    ),
                  );
                }}
                className="flex-1 rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none dark:border-neutral-700 dark:bg-neutral-800"
              >
                {ASSET_CLASS_OPTIONS.filter(
                  (opt) => opt.value === row.assetClass || !usedClasses.has(opt.value),
                ).map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <div className="relative w-24">
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max="100"
                  step="0.1"
                  value={row.percentText}
                  onChange={(e) =>
                    setRows((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, percentText: e.target.value } : item,
                      ),
                    )
                  }
                  className="w-full rounded-xl border border-neutral-200 bg-white py-2 pr-7 pl-2.5 text-right text-sm font-semibold tabular-nums outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
                />
                <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-neutral-400">
                  %
                </span>
              </div>

              <button
                type="button"
                aria-label="移除類別"
                disabled={rows.length <= 1}
                onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                className="rounded-lg p-2 text-neutral-400 hover:bg-neutral-100 hover:text-rose-500 disabled:opacity-30 dark:hover:bg-neutral-800"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}

          {unusedOptions.length > 0 && (
            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-900 dark:text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              新增資產類別
            </button>
          )}
        </div>

        <label className="block space-y-1 border-t border-neutral-100 pt-3 dark:border-neutral-800">
          <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
            偏離提醒門檻（百分點，預設 5%）
          </span>
          <input
            type="number"
            inputMode="decimal"
            min="0.5"
            max="50"
            step="0.5"
            value={thresholdPctText}
            onChange={(e) => setThresholdPctText(e.target.value)}
            className="w-32 rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm tabular-nums outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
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
            disabled={!validation.valid || isSaving}
            className="flex-1 rounded-xl bg-neutral-950 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40 dark:bg-white dark:text-neutral-950"
          >
            {isSaving ? '儲存中...' : '儲存目標配置'}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}
