import { Lock } from 'lucide-react';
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
      description="所有投資績效皆由交易紀錄即時演算，無手動修改"
    >
      <div className="space-y-4">
        <div className="space-y-2 rounded-xl bg-neutral-100 px-3.5 py-3 dark:bg-neutral-800">
          <div>
            <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              計算公式
            </p>
            <p className="mt-1 font-mono text-xs font-semibold text-neutral-900 dark:text-white">
              {formula.formula}
            </p>
          </div>
          {formula.substituted && (
            <div className="border-t border-neutral-200/80 pt-2 dark:border-neutral-700">
              <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                代入數值
              </p>
              <p className="mt-1 font-mono text-xs tabular-nums text-neutral-800 dark:text-neutral-100">
                {formula.substituted}
              </p>
            </div>
          )}
        </div>

        <dl className="divide-y divide-neutral-100 rounded-xl border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
          {formula.inputs.map((item) => (
            <div
              key={item.label}
              className="flex items-center justify-between px-3.5 py-2.5 text-xs"
            >
              <dt className="text-neutral-500 dark:text-neutral-400">
                {item.label}
              </dt>
              <dd className="font-semibold tabular-nums text-neutral-900 dark:text-white">
                {item.value}
              </dd>
            </div>
          ))}
          <div className="flex items-center justify-between px-3.5 py-2.5 text-xs">
            <dt className="text-neutral-500 dark:text-neutral-400">
              報價／資料基準日
            </dt>
            <dd className="font-semibold tabular-nums text-neutral-900 dark:text-white">
              {formula.asOfDate ?? '尚無報價資料'}
            </dd>
          </div>
        </dl>

        {quoteFreshness === 'stale' && (
          <p className="rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900/70 dark:text-neutral-300">
            最新可用收盤價（資料日期：{formula.asOfDate ?? '—'}
            ）：若逢週末、國定假日或連續假期休市屬正常現象，將於次一交易日收盤後自動更新。
          </p>
        )}

        {quoteFreshness === 'missing' && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
            尚無此標的收盤報價：系統已自動相容純數字與 .TW／.TWO 代號。請等待週一至週五 15:30
            自動同步，或於 GitHub Actions 手動執行「Update TW Market Prices」立即抓取。
          </p>
        )}

        <p className="flex items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          報酬率與損益由原始交易自動計算，不可手動修改。
        </p>
      </div>
    </ModalSheet>
  );
}
