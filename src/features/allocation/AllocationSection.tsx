import { useMemo, useState } from 'react';
import { AlertTriangle, SlidersHorizontal } from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { calculateRebalanceSummary } from '@/domain/allocation';
import { formatBpsPercent, formatMinorCurrency } from '@/domain/money';
import { AllocationTargetSheet } from '@/features/allocation/AllocationTargetSheet';
import { useAuth } from '@/features/auth/AuthContext';
import {
  useAllocationTarget,
  useSaveAllocationTarget,
} from '@/services/allocation.service';
import type { AssetClass, MinorUnit } from '@/types/finance';

interface AllocationSectionProps {
  actualByClassTwd: Partial<Record<AssetClass, MinorUnit>>;
}

export function AllocationSection({ actualByClassTwd }: AllocationSectionProps) {
  const { patchSettings } = useAuth();
  const { data: targetDoc, isLoading } = useAllocationTarget();
  const saveMutation = useSaveAllocationTarget();
  const [sheetOpen, setSheetOpen] = useState(false);

  const rebalance = useMemo(() => {
    if (!targetDoc) return null;
    try {
      return calculateRebalanceSummary(actualByClassTwd, targetDoc);
    } catch {
      return null;
    }
  }, [actualByClassTwd, targetDoc]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-neutral-900 dark:text-white">
            資產配置與再平衡
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            依目標比例計算偏離與調整金額（不推薦任何個股或商品）
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="inline-flex items-center gap-1 rounded-xl bg-neutral-950 px-3 py-1.5 text-xs font-semibold text-white dark:bg-white dark:text-neutral-950"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          {targetDoc ? '調整目標' : '設定目標'}
        </button>
      </div>

      {isLoading ? (
        <div className="h-36 animate-pulse rounded-2xl bg-neutral-200/70 dark:bg-neutral-800/70" />
      ) : !rebalance ? (
        <section className="rounded-2xl border border-dashed border-neutral-300 bg-white p-6 text-center dark:border-neutral-700 dark:bg-[#141414]">
          <p className="text-sm font-semibold text-neutral-900 dark:text-white">
            尚未設定目標資產配置
          </p>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            設定各資產類別的目標百分比（總和 100%）後，系統將自動追蹤偏離度並試算再平衡金額。
          </p>
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="mt-4 rounded-xl bg-neutral-950 px-4 py-2 text-xs font-semibold text-white dark:bg-white dark:text-neutral-950"
          >
            立即設定目標比例
          </button>
        </section>
      ) : (
        <>
          {rebalance.hasAlert && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <p>
                部分資產類別偏離已超過門檻（
                {formatBpsPercent(rebalance.thresholdBps, 1)}
                ），可參考下方再平衡金額自行評估調整。
              </p>
            </div>
          )}

          <section className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-[#141414]">
            <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
              <span>參與配置資產總額</span>
              <span className="font-bold tabular-nums text-neutral-900 dark:text-white">
                {formatMinorCurrency(rebalance.totalAllocatedAssetsTwd, 'TWD')}
              </span>
            </div>

            <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {rebalance.buckets.map((bucket) => {
                const actualPct = Math.min(100, bucket.actualBps / 100);
                const targetPct = Math.min(100, bucket.targetBps / 100);
                return (
                  <li key={bucket.assetClass} className="space-y-2 py-3 first:pt-1 last:pb-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold text-neutral-900 dark:text-white">
                          {bucket.label}
                        </span>
                        {bucket.isOverThreshold && (
                          <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                            偏離提醒
                          </span>
                        )}
                      </div>
                      <span className="text-xs font-semibold tabular-nums text-neutral-700 dark:text-neutral-200">
                        {formatMinorCurrency(bucket.actualValueTwd, 'TWD')}
                      </span>
                    </div>

                    {/* 實際比例 vs 目標標記線 */}
                    <div className="relative h-2.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                      <div
                        className={cn(
                          'h-full rounded-full transition-all',
                          bucket.isOverThreshold ? 'bg-amber-500' : 'bg-neutral-900 dark:bg-neutral-100',
                        )}
                        style={{ width: `${actualPct}%` }}
                      />
                      <div
                        title={`目標 ${targetPct}%`}
                        className="absolute top-0 bottom-0 w-0.5 bg-neutral-950 dark:bg-white"
                        style={{ left: `${targetPct}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
                      <span className="text-neutral-500 dark:text-neutral-400">
                        實際 <b>{formatBpsPercent(bucket.actualBps, 1)}</b> ／ 目標{' '}
                        <b>{formatBpsPercent(bucket.targetBps, 1)}</b>（偏離{' '}
                        <span
                          className={cn(
                            'font-semibold',
                            bucket.isOverThreshold
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-neutral-700 dark:text-neutral-200',
                          )}
                        >
                          {formatBpsPercent(bucket.driftBps, 1, true)}
                        </span>
                        ）
                      </span>

                      <span
                        className={cn(
                          'font-semibold',
                          bucket.rebalanceDeltaTwd > 0
                            ? 'text-neutral-900 dark:text-white'
                            : bucket.rebalanceDeltaTwd < 0
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-neutral-400',
                        )}
                      >
                        {bucket.rebalanceDeltaTwd > 0
                          ? `需買入 ${formatMinorCurrency(bucket.rebalanceDeltaTwd, 'TWD')}`
                          : bucket.rebalanceDeltaTwd < 0
                            ? `需賣出 ${formatMinorCurrency(Math.abs(bucket.rebalanceDeltaTwd), 'TWD')}`
                            : '符合目標'}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}

      <AllocationTargetSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        existingTarget={targetDoc ?? null}
        isSaving={saveMutation.isPending}
        onSave={async (payload) => {
          await saveMutation.mutateAsync(payload);
          void patchSettings({
            rebalanceThresholdBps: payload.rebalanceThresholdBps,
          }).catch(() => {});
        }}
      />
    </div>
  );
}
