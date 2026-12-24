import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, PieChart } from 'echarts/charts';
import {
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { formatBpsPercent, formatMinorCurrency } from '@/domain/money';
import type {
  AllocationBucketSummary,
  AssetClass,
  MinorUnit,
} from '@/types/finance';

echarts.use([
  PieChart,
  BarChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  CanvasRenderer,
]);

export const ASSET_CLASS_COLORS: Readonly<Record<AssetClass, string>> = {
  tw_equity: '#2563eb', // 藍
  us_equity: '#7c3aed', // 紫
  etf: '#0891b2', // 青
  bond: '#059669', // 綠
  cash: '#525252', // 深灰
  fund: '#d97706', // 琥珀
  fx: '#0284c7', // 天藍
  real_estate: '#b45309', // 棕橘
  other: '#64748b', // 岩灰
};

export function getAssetClassColor(assetClass: AssetClass): string {
  return ASSET_CLASS_COLORS[assetClass] ?? '#64748b';
}

export type AllocationChartType = 'donut' | 'bar';

interface AllocationComparisonChartProps {
  buckets: readonly AllocationBucketSummary[];
  totalAllocatedAssetsTwd: MinorUnit;
  chartType: AllocationChartType;
}

/**
 * 資產配置視覺化圖表（ECharts）：
 * - donut：雙環圓環圖（外環：目前實際佔比；內環：目標比例）
 * - bar：水平群組長條圖（並列對比實際佔比 vs. 目標比例，超門檻高亮）
 */
export function AllocationComparisonChart({
  buckets,
  totalAllocatedAssetsTwd,
  chartType,
}: AllocationComparisonChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = echarts.init(el);
    const isDark = document.documentElement.classList.contains('dark');
    const borderColor = isDark ? '#141414' : '#ffffff';
    const textColor = isDark ? '#d4d4d4' : '#404040';
    const mutedAxisColor = isDark ? '#404040' : '#e5e5e5';
    const targetBarColor = isDark ? '#525252' : '#d4d4d4';

    const bucketMap = new Map(buckets.map((b) => [b.label, b]));

    if (chartType === 'donut') {
      const actualData = buckets
        .filter((b) => b.actualBps > 0)
        .map((b) => ({
          name: b.label,
          value: b.actualValueTwd,
          itemStyle: { color: getAssetClassColor(b.assetClass) },
        }));

      const targetData = buckets
        .filter((b) => b.targetBps > 0)
        .map((b) => ({
          name: b.label,
          value: Number((b.targetBps / 100).toFixed(2)),
          itemStyle: {
            color: getAssetClassColor(b.assetClass),
            opacity: 0.45,
          },
        }));

      chart.setOption({
        tooltip: {
          trigger: 'item',
          confine: true,
          formatter: (params: { name: string; seriesName: string }) => {
            const b = bucketMap.get(params.name);
            if (!b) return params.name;
            return [
              `<strong>${b.label}</strong>（${params.seriesName}）`,
              `金額：${formatMinorCurrency(b.actualValueTwd, 'TWD')}`,
              `實際佔比：${formatBpsPercent(b.actualBps, 1)}`,
              `目標比例：${formatBpsPercent(b.targetBps, 1)}`,
              `偏離：${formatBpsPercent(b.driftBps, 1, true)}`,
            ].join('<br/>');
          },
        },
        series: [
          {
            name: '目標比例（內環）',
            type: 'pie',
            radius: ['42%', '54%'],
            avoidLabelOverlap: true,
            itemStyle: { borderRadius: 4, borderColor, borderWidth: 1.5 },
            label: { show: false },
            data: targetData,
          },
          {
            name: '目前實際（外環）',
            type: 'pie',
            radius: ['60%', '84%'],
            avoidLabelOverlap: true,
            itemStyle: { borderRadius: 6, borderColor, borderWidth: 2 },
            label: { show: false },
            data:
              actualData.length > 0
                ? actualData
                : [
                    {
                      name: '尚無配置資產',
                      value: 1,
                      itemStyle: { color: mutedAxisColor },
                    },
                  ],
          },
        ],
      });
    } else {
      const reversed = [...buckets].reverse();
      const labels = reversed.map((b) => b.label);

      chart.setOption({
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: 'shadow' },
          confine: true,
          formatter: (params: Array<{ name: string }>) => {
            const name = params[0]?.name;
            const b = name ? bucketMap.get(name) : undefined;
            if (!b) return name ?? '';
            return [
              `<strong>${b.label}</strong>`,
              `目前金額：${formatMinorCurrency(b.actualValueTwd, 'TWD')}`,
              `實際佔比：${formatBpsPercent(b.actualBps, 1)}`,
              `目標比例：${formatBpsPercent(b.targetBps, 1)}`,
              `偏離百分點：${formatBpsPercent(b.driftBps, 1, true)}`,
            ].join('<br/>');
          },
        },
        legend: {
          top: 0,
          right: 0,
          itemWidth: 10,
          itemHeight: 10,
          textStyle: { color: textColor, fontSize: 11 },
          data: ['實際佔比', '目標比例'],
        },
        grid: {
          left: 8,
          right: 44,
          top: 30,
          bottom: 8,
          containLabel: true,
        },
        xAxis: {
          type: 'value',
          min: 0,
          max: (val: { max: number }) =>
            Math.min(100, Math.max(20, Math.ceil(val.max / 10) * 10 + 10)),
          axisLabel: {
            color: textColor,
            fontSize: 10,
            formatter: '{value}%',
          },
          splitLine: { lineStyle: { color: mutedAxisColor, type: 'dashed' } },
        },
        yAxis: {
          type: 'category',
          data: labels,
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { color: textColor, fontSize: 11, fontWeight: 600 },
        },
        series: [
          {
            name: '實際佔比',
            type: 'bar',
            barMaxWidth: 14,
            data: reversed.map((b) => ({
              value: Number((b.actualBps / 100).toFixed(1)),
              itemStyle: {
                color: b.isOverThreshold
                  ? '#f59e0b'
                  : getAssetClassColor(b.assetClass),
                borderRadius: [0, 6, 6, 0],
              },
            })),
            label: {
              show: true,
              position: 'right',
              color: textColor,
              fontSize: 10,
              formatter: '{c}%',
            },
          },
          {
            name: '目標比例',
            type: 'bar',
            barMaxWidth: 14,
            data: reversed.map((b) => ({
              value: Number((b.targetBps / 100).toFixed(1)),
              itemStyle: {
                color: targetBarColor,
                borderRadius: [0, 6, 6, 0],
              },
            })),
            label: {
              show: true,
              position: 'right',
              color: isDark ? '#a3a3a3' : '#737373',
              fontSize: 10,
              formatter: '{c}%',
            },
          },
        ],
      });
    }

    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [buckets, chartType, totalAllocatedAssetsTwd]);

  if (chartType === 'donut') {
    return (
      <div className="space-y-2">
        <div className="relative mx-auto h-60 w-full max-w-xs">
          <div ref={containerRef} className="h-full w-full" />
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[10px] text-neutral-500 dark:text-neutral-400">
              總配置資產
            </span>
            <span className="mt-0.5 text-sm font-bold tabular-nums text-neutral-950 dark:text-white">
              {formatMinorCurrency(totalAllocatedAssetsTwd, 'TWD')}
            </span>
          </div>
        </div>
        <p className="text-center text-[11px] text-neutral-500 dark:text-neutral-400">
          外環：目前實際佔比 · 內環（淡色）：目標配置比例
        </p>
      </div>
    );
  }

  const barHeight = Math.max(200, buckets.length * 52 + 48);
  return (
    <div style={{ height: `${barHeight}px` }} className="w-full">
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}

interface CompactAllocationDonutProps {
  buckets: readonly AllocationBucketSummary[];
  totalAllocatedAssetsTwd: MinorUnit;
}

/** 首頁卡片用精簡雙環配置圓環圖 */
export function CompactAllocationDonut({
  buckets,
  totalAllocatedAssetsTwd,
}: CompactAllocationDonutProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = echarts.init(el);
    const isDark = document.documentElement.classList.contains('dark');
    const borderColor = isDark ? '#141414' : '#ffffff';
    const mutedColor = isDark ? '#262626' : '#e5e5e5';
    const bucketMap = new Map(buckets.map((b) => [b.label, b]));

    const actualData = buckets
      .filter((b) => b.actualBps > 0)
      .map((b) => ({
        name: b.label,
        value: b.actualValueTwd,
        itemStyle: {
          color: b.isOverThreshold
            ? '#f59e0b'
            : getAssetClassColor(b.assetClass),
        },
      }));

    const targetData = buckets
      .filter((b) => b.targetBps > 0)
      .map((b) => ({
        name: b.label,
        value: Number((b.targetBps / 100).toFixed(2)),
        itemStyle: {
          color: getAssetClassColor(b.assetClass),
          opacity: 0.4,
        },
      }));

    chart.setOption({
      tooltip: {
        trigger: 'item',
        confine: true,
        formatter: (params: { name: string }) => {
          const b = bucketMap.get(params.name);
          if (!b) return params.name;
          return `${b.label}<br/>實際 ${formatBpsPercent(b.actualBps, 1)} ／ 目標 ${formatBpsPercent(b.targetBps, 1)}<br/>偏離 ${formatBpsPercent(b.driftBps, 1, true)}`;
        },
      },
      series: [
        {
          name: '目標',
          type: 'pie',
          radius: ['42%', '54%'],
          itemStyle: { borderColor, borderWidth: 1 },
          label: { show: false },
          data: targetData,
        },
        {
          name: '實際',
          type: 'pie',
          radius: ['62%', '88%'],
          itemStyle: { borderRadius: 4, borderColor, borderWidth: 1.5 },
          label: { show: false },
          data:
            actualData.length > 0
              ? actualData
              : [{ name: '尚無資產', value: 1, itemStyle: { color: mutedColor } }],
        },
      ],
    });

    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [buckets, totalAllocatedAssetsTwd]);

  return (
    <div className="relative h-32 w-32 shrink-0">
      <div ref={containerRef} className="h-full w-full" />
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-2 text-center">
        <span className="text-[9px] text-neutral-400">配置總額</span>
        <span className="text-[11px] font-bold tabular-nums text-neutral-900 dark:text-white">
          {totalAllocatedAssetsTwd >= 10000
            ? `${(totalAllocatedAssetsTwd / 10000).toFixed(1)}萬`
            : formatMinorCurrency(totalAllocatedAssetsTwd, 'TWD', {
                showCurrencySymbol: false,
              })}
        </span>
      </div>
    </div>
  );
}
