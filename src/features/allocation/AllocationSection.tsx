import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calculator,
  Info,
  PieChart as PieChartIcon,
  SlidersHorizontal,
} from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { calculateRebalanceSimulation } from '@/domain/allocation';
import { formatBpsPercent, formatMinorCurrency } from '@/domain/money';
import {
  AllocationComparisonChart,
  getAssetClassColor,
  type AllocationChartType,
} from '@/features/allocation/AllocationCharts';
import { AllocationTargetSheet } from '@/features/allocation/AllocationTargetSheet';
import { useAuth } from '@/features/auth/AuthContext';
import {
  useAllocationTarget,
  useSaveAllocationTarget,
} from '@/services/allocation.service';
import type {
  AssetClass,
  ContributionRebalanceStrategy,
  MinorUnit,
  RebalanceSimulationMode,
} from '@/types/finance';

const QUICK_CONTRIBUTION_AMOUNTS: ReadonlyArray<{ label: string; amount: MinorUnit }> = [
  { label: '+1 萬', amount: 10000 },
  { label: '+5 萬', amount: 50000 },
  { label: '+10 萬', amount: 100000 },
  { label: '+30 萬', amount: 300000 },
];

interface AllocationSectionProps {
  actualByClassTwd: Partial<Record<AssetClass, MinorUnit>>;
}

export function AllocationSection({ actualByClassTwd }: AllocationSectionProps) {
  const { patchSettings } = useAuth();
  const { data: targetDoc, isLoading } = useAllocationTarget();
  const saveMutation = useSaveAllocationTarget();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [chartType, setChartType] = useState<AllocationChartType>('donut');
  const [simMode, setSimMode] = useState<RebalanceSimulationMode>('existing');
  const [strategy, setStrategy] =
    useState<ContributionRebalanceStrategy>('buy_only');
  const [contributionText, setContributionText] = useState('100000');

  const parsedContributionTwd = useMemo(() => {
    const cleaned = contributionText.replace(/,/g, '').trim();
    if (!cleaned) return 0;
    const num = Number(cleaned);
    if (!Number.isFinite(num) || num < 0) return 0;
    return Math.round(num);
  }, [contributionText]);

  const simulation = useMemo(() => {
    if (!targetDoc) return null;
    try {
      return calculateRebalanceSimulation({
        actualByClassTwd,
        targetDoc,
        mode: simMode,
        contributionTwd: simMode === 'contribution' ? parsedContributionTwd : 0,
        strategy,
      });
    } catch {
      return null;
    }
  }, [actualByClassTwd, parsedContributionTwd, simMode, strategy, targetDoc]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-neutral-900 dark:text-white">
            資產配置與再平衡
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            視覺化對比實際 vs. 目標比例，並支援單筆加碼預覽試算
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-neutral-950 px-3 py-1.5 text-xs font-semibold text-white dark:bg-white dark:text-neutral-950"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          {targetDoc ? '調整目標' : '設定目標'}
        </button>
      </div>

      {isLoading ? (
        <div className="h-44 animate-pulse rounded-2xl bg-neutral-200/70 dark:bg-neutral-800/70" />
      ) : !simulation ? (
        <section className="rounded-2xl border border-dashed border-neutral-300 bg-white p-6 text-center dark:border-neutral-700 dark:bg-[#141414]">
          <p className="text-sm font-semibold text-neutral-900 dark:text-white">
            尚未設定目標資產配置
          </p>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            設定各資產類別的目標百分比（總和須為 100%）後，系統將繪製配置圖表並提供再平衡試算。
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
          {/* 偏離超過門檻警示 */}
          {simulation.hasAlert && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <p>
                部分資產類別目前偏離目標已超過門檻（
                {formatBpsPercent(simulation.thresholdBps, 1)}
                ），可使用下方再平衡計算器試算調整金額與預估比例。
              </p>
            </div>
          )}

          {/* 卡片 1：資產配置視覺化圖表（圓環對比 / 水平長條圖） */}
          <section className="wn-card space-y-4 rounded-2xl p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-neutral-950 dark:text-white">
                  目前實際佔比 vs. 目標比例
                </h3>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  偏離提醒門檻：±{formatBpsPercent(simulation.thresholdBps, 1)}
                </p>
              </div>

              <div className="flex rounded-lg bg-neutral-100 p-0.5 text-[11px] dark:bg-neutral-800">
                <button
                  type="button"
                  onClick={() => setChartType('donut')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold transition',
                    chartType === 'donut'
                      ? 'bg-white text-neutral-950 shadow-2xs dark:bg-[#141414] dark:text-white'
                      : 'text-neutral-500 dark:text-neutral-400',
                  )}
                >
                  <PieChartIcon className="h-3.5 w-3.5" />
                  圓環圖
                </button>
                <button
                  type="button"
                  onClick={() => setChartType('bar')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold transition',
                    chartType === 'bar'
                      ? 'bg-white text-neutral-950 shadow-2xs dark:bg-[#141414] dark:text-white'
                      : 'text-neutral-500 dark:text-neutral-400',
                  )}
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  長條圖
                </button>
              </div>
            </div>

            <AllocationComparisonChart
              buckets={simulation.buckets}
              totalAllocatedAssetsTwd={simulation.currentTotalTwd}
              chartType={chartType}
            />

            {/* 圖例與各類別金額／偏離一覽 */}
            <div className="grid grid-cols-1 gap-2 border-t border-neutral-100 pt-3 sm:grid-cols-2 dark:border-neutral-800">
              {simulation.buckets.map((bucket) => (
                <div
                  key={bucket.assetClass}
                  className="flex items-center justify-between gap-2 rounded-xl bg-neutral-50/80 px-3 py-2 text-xs dark:bg-neutral-900/60"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor: getAssetClassColor(bucket.assetClass),
                      }}
                    />
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-neutral-900 dark:text-white">
                        {bucket.label}
                      </p>
                      <p className="text-[11px] tabular-nums text-neutral-500 dark:text-neutral-400">
                        {formatMinorCurrency(bucket.actualValueTwd, 'TWD')}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0 text-right tabular-nums">
                    <p className="font-semibold text-neutral-900 dark:text-white">
                      {formatBpsPercent(bucket.actualBps, 1)}{' '}
                      <span className="font-normal text-neutral-400">
                        / {formatBpsPercent(bucket.targetBps, 1)}
                      </span>
                    </p>
                    <p
                      className={cn(
                        'text-[11px] font-semibold',
                        bucket.isOverThreshold
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-neutral-500 dark:text-neutral-400',
                      )}
                    >
                      偏離 {formatBpsPercent(bucket.driftBps, 1, true)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 卡片 2：再平衡計算器（預覽模式，不改動真實交易） */}
          <section className="wn-card space-y-4 rounded-2xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-neutral-950 text-white dark:bg-white dark:text-neutral-950">
                  <Calculator className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-neutral-950 dark:text-white">
                    再平衡計算器
                  </h3>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    預覽試算模式 · 不會變更真實帳戶與交易
                  </p>
                </div>
              </div>
            </div>

            {/* 切換：以現有總資產再平衡 / 新增投入金額試算 */}
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-neutral-100 p-1 dark:bg-neutral-800">
              <button
                type="button"
                onClick={() => setSimMode('existing')}
                className={cn(
                  'rounded-lg py-2 text-xs font-semibold transition',
                  simMode === 'existing'
                    ? 'bg-white text-neutral-950 shadow-2xs dark:bg-[#141414] dark:text-white'
                    : 'text-neutral-500 dark:text-neutral-400',
                )}
              >
                以現有總資產再平衡
              </button>
              <button
                type="button"
                onClick={() => setSimMode('contribution')}
                className={cn(
                  'rounded-lg py-2 text-xs font-semibold transition',
                  simMode === 'contribution'
                    ? 'bg-white text-neutral-950 shadow-2xs dark:bg-[#141414] dark:text-white'
                    : 'text-neutral-500 dark:text-neutral-400',
                )}
              >
                新增投入試算（單筆加碼）
              </button>
            </div>

            {/* 新增投入金額控制區 */}
            {simMode === 'contribution' && (
              <div className="space-y-3 rounded-xl border border-neutral-200/80 bg-neutral-50/70 p-3 dark:border-neutral-800 dark:bg-neutral-900/50">
                <div className="space-y-1.5">
                  <label
                    htmlFor="rebalance-contribution-input"
                    className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200"
                  >
                    預計單筆加碼投入金額（TWD）
                  </label>
                  <div className="relative">
                    <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-xs font-semibold text-neutral-400">
                      NT$
                    </span>
                    <input
                      id="rebalance-contribution-input"
                      type="text"
                      inputMode="numeric"
                      value={contributionText}
                      onChange={(e) =>
                        setContributionText(e.target.value.replace(/[^\d]/g, ''))
                      }
                      placeholder="輸入新增投入金額，例如 100000"
                      className="w-full rounded-xl border border-neutral-200 bg-white py-2 pr-3 pl-11 text-sm font-bold tabular-nums outline-none focus:border-neutral-950 dark:border-neutral-700 dark:bg-neutral-950 dark:focus:border-white"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {QUICK_CONTRIBUTION_AMOUNTS.map((preset) => (
                      <button
                        key={preset.amount}
                        type="button"
                        onClick={() =>
                          setContributionText(
                            String(parsedContributionTwd + preset.amount),
                          )
                        }
                        className="rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-neutral-700 transition hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
                      >
                        {preset.label}
                      </button>
                    ))}
                    {parsedContributionTwd > 0 && (
                      <button
                        type="button"
                        onClick={() => setContributionText('0')}
                        className="rounded-lg px-2 py-1 text-[11px] font-medium text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
                      >
                        歸零
                      </button>
                    )}
                  </div>
                </div>

                {/* 加碼策略選擇 */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200/70 pt-2.5 dark:border-neutral-800">
                  <span className="text-[11px] font-medium text-neutral-600 dark:text-neutral-300">
                    分配方式
                  </span>
                  <div className="flex rounded-lg bg-neutral-200/70 p-0.5 text-[11px] dark:bg-neutral-800">
                    <button
                      type="button"
                      onClick={() => setStrategy('buy_only')}
                      className={cn(
                        'rounded-md px-2.5 py-1 font-semibold transition',
                        strategy === 'buy_only'
                          ? 'bg-white text-neutral-950 shadow-2xs dark:bg-[#141414] dark:text-white'
                          : 'text-neutral-500 dark:text-neutral-400',
                      )}
                    >
                      只買不賣（優先補低配）
                    </button>
                    <button
                      type="button"
                      onClick={() => setStrategy('full_rebalance')}
                      className={cn(
                        'rounded-md px-2.5 py-1 font-semibold transition',
                        strategy === 'full_rebalance'
                          ? 'bg-white text-neutral-950 shadow-2xs dark:bg-[#141414] dark:text-white'
                          : 'text-neutral-500 dark:text-neutral-400',
                      )}
                    >
                      含買賣完整對齊
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* 試算總覽摘要 */}
            <div className="grid grid-cols-3 gap-2 rounded-xl bg-neutral-50 p-3 text-center text-xs tabular-nums dark:bg-neutral-900/70">
              <div>
                <p className="text-[10px] text-neutral-500 dark:text-neutral-400">
                  試算後總資產
                </p>
                <p className="mt-0.5 font-bold text-neutral-950 dark:text-white">
                  {formatMinorCurrency(simulation.projectedTotalTwd, 'TWD')}
                </p>
              </div>
              <div className="border-x border-neutral-200/80 dark:border-neutral-800">
                <p className="text-[10px] text-neutral-500 dark:text-neutral-400">
                  建議買入合計
                </p>
                <p className="text-gain mt-0.5 font-bold">
                  {formatMinorCurrency(simulation.totalBuyTwd, 'TWD', {
                    showSign: simulation.totalBuyTwd > 0,
                  })}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-neutral-500 dark:text-neutral-400">
                  建議賣出合計
                </p>
                <p className="text-loss mt-0.5 font-bold">
                  {simulation.totalSellTwd > 0
                    ? formatMinorCurrency(-simulation.totalSellTwd, 'TWD')
                    : 'NT$0'}
                </p>
              </div>
            </div>

            {/* 各類別試算明細 */}
            <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {simulation.buckets.map((bucket) => {
                const actualPct = Math.min(100, bucket.actualBps / 100);
                const projectedPct = Math.min(100, bucket.projectedBps / 100);
                const targetPct = Math.min(100, bucket.targetBps / 100);
                const barColor = getAssetClassColor(bucket.assetClass);

                return (
                  <li
                    key={bucket.assetClass}
                    className="space-y-2 py-3 first:pt-1 last:pb-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: barColor }}
                        />
                        <span className="truncate text-sm font-semibold text-neutral-900 dark:text-white">
                          {bucket.label}
                        </span>
                        {bucket.isOverThreshold && (
                          <span className="shrink-0 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                            超門檻
                          </span>
                        )}
                      </div>

                      <span
                        className={cn(
                          'shrink-0 rounded-lg px-2 py-0.5 text-xs font-bold tabular-nums',
                          bucket.suggestedDeltaTwd > 0
                            ? 'bg-neutral-950 text-white dark:bg-white dark:text-neutral-950'
                            : bucket.suggestedDeltaTwd < 0
                              ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-300'
                              : 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400',
                        )}
                      >
                        {bucket.suggestedDeltaTwd > 0
                          ? `建議買入 ${formatMinorCurrency(bucket.suggestedDeltaTwd, 'TWD')}`
                          : bucket.suggestedDeltaTwd < 0
                            ? `建議賣出 ${formatMinorCurrency(Math.abs(bucket.suggestedDeltaTwd), 'TWD')}`
                            : '維持現狀'}
                      </span>
                    </div>

                    {/* 調整前後進度條（實色為調整後預估，虛影為目前，豎線為目標） */}
                    <div className="relative h-2.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                      <div
                        className="absolute top-0 bottom-0 left-0 rounded-full opacity-30"
                        style={{
                          width: `${actualPct}%`,
                          backgroundColor: barColor,
                        }}
                      />
                      <div
                        className="relative h-full rounded-full transition-all"
                        style={{
                          width: `${projectedPct}%`,
                          backgroundColor: bucket.projectedIsOverThreshold
                            ? '#f59e0b'
                            : barColor,
                        }}
                      />
                      <div
                        title={`目標 ${targetPct}%`}
                        className="absolute top-0 bottom-0 w-0.5 bg-neutral-950 dark:bg-white"
                        style={{ left: `${targetPct}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-neutral-500 dark:text-neutral-400">
                      <span>
                        比例：{formatBpsPercent(bucket.actualBps, 1)} →{' '}
                        <strong className="text-neutral-950 dark:text-white">
                          {formatBpsPercent(bucket.projectedBps, 1)}
                        </strong>{' '}
                        （目標 {formatBpsPercent(bucket.targetBps, 1)}，調整後偏離{' '}
                        <span
                          className={cn(
                            'font-semibold',
                            bucket.projectedIsOverThreshold
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-neutral-700 dark:text-neutral-200',
                          )}
                        >
                          {formatBpsPercent(bucket.projectedDriftBps, 1, true)}
                        </span>
                        ）
                      </span>
                      <span>
                        {formatMinorCurrency(bucket.actualValueTwd, 'TWD')} →{' '}
                        <strong className="text-neutral-800 dark:text-neutral-200">
                          {formatMinorCurrency(bucket.projectedValueTwd, 'TWD')}
                        </strong>
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>

            {/* 免責聲明 */}
            <div className="flex items-start gap-2 rounded-xl border border-neutral-200/80 bg-neutral-50/90 p-3 text-[11px] leading-relaxed text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900/60 dark:text-neutral-400">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neutral-400" />
              <p>
                <strong>免責聲明：</strong>
                本再平衡計算器僅依您自訂的資產類別目標比例與帳面金額進行數學試算，
                <strong>不構成任何投資建議，亦不推薦任何個股、ETF、基金或金融商品</strong>
                。試算結果屬預覽模式，不會自動修改真實交易；實際調整前請自行評估手續費、稅負與個人風險承受度。
              </p>
            </div>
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
