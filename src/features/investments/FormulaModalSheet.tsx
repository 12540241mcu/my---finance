import { ModalSheet } from '@/components/ui/ModalSheet';
import type { FormulaBreakdown, QuoteFreshnessStatus } from '@/types/finance';

interface FormulaModalSheetProps {
  formula: FormulaBreakdown | null;
  quoteFreshness?: QuoteFreshnessStatus;
  onClose: () => void;
}

export function FormulaModalSheet({
  formula,
  quoteFreshness,
  onClose,
}: FormulaModalSheetProps) {
  if (!formula) return null;

  return (
    <ModalSheet
      open={Boolean(formula)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={formula.title}
      description="所有投資績效皆由交易紀錄計算，無手動修改"
    >
      <div className="space-y-4">
        <div className="rounded-xl bg-slate-100 px-3.5 py-3 dark:bg-slate-800">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            計算公式
          </p>
          <p className="mt-1 font-mono text-xs font-semibold text-slate-900 dark:text-white">
            {formula.formula}
          </p>
        </div>

        <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {formula.inputs.map((item) => (
            <div
              key={item.label}
              className="flex items-center justify-between px-3.5 py-2.5 text-xs"
            >
              <dt className="text-slate-500 dark:text-slate-400">{item.label}</dt>
              <dd className="font-semibold tabular-nums text-slate-900 dark:text-white">
                {item.value}
              </dd>
            </div>
          ))}
          <div className="flex items-center justify-between px-3.5 py-2.5 text-xs">
            <dt className="text-slate-500 dark:text-slate-400">報價／資料基準日</dt>
            <dd className="font-semibold tabular-nums text-slate-900 dark:text-white">
              {formula.asOfDate ?? '尚無報價資料'}
            </dd>
          </div>
        </dl>

        {quoteFreshness === 'stale' && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
            價格可能過期：收盤報價距離今日已超過 1 個交易日，請待排程更新或檢查標的代號。
          </p>
        )}

        {quoteFreshness === 'missing' && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
            尚無此標的收盤報價：請確認台股上市代號以 .TW 結尾（如 0050.TW）、上櫃以 .TWO 結尾（如
            00679B.TWO），下次排程將自動同步。
          </p>
        )}
      </div>
    </ModalSheet>
  );
}
