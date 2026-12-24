import { useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { cn } from '@/components/ui/cn';
import { formatMinorCurrency } from '@/domain/money';
import { daysBetweenIsoDates, getTodayIsoDate } from '@/lib/date';
import type { NetWorthSnapshot } from '@/types/finance';

echarts.use([LineChart, GridComponent, TooltipComponent, CanvasRenderer]);

type RangeKey = '1M' | '6M' | '1Y' | 'ALL';

const RANGE_OPTIONS: Array<{ key: RangeKey; label: string; days: number | null }> = [
  { key: '1M', label: '1 個月', days: 30 },
  { key: '6M', label: '6 個月', days: 180 },
  { key: '1Y', label: '1 年', days: 365 },
  { key: 'ALL', label: '全部', days: null },
];

interface NetWorthTrendChartProps {
  snapshots: readonly NetWorthSnapshot[];
}

export function NetWorthTrendChart({ snapshots }: NetWorthTrendChartProps) {
  const [range, setRange] = useState<RangeKey>('1M');
  const chartRef = useRef<HTMLDivElement>(null);

  const filteredSnapshots = useMemo(() => {
    const today = getTodayIsoDate();
    const days = RANGE_OPTIONS.find((r) => r.key === range)?.days ?? null;
    if (days === null) return [...snapshots];
    return snapshots.filter((s) => daysBetweenIsoDates(s.date, today) <= days);
  }, [range, snapshots]);

  useEffect(() => {
    const el = chartRef.current;
    if (!el || filteredSnapshots.length === 0) return;

    const chart = echarts.init(el);
    const isDark = document.documentElement.classList.contains('dark');
    const axisColor = isDark ? '#94a3b8' : '#64748b';
    const gridLineColor = isDark ? '#1e293b' : '#f1f5f9';

    chart.setOption({
      grid: { top: 18, right: 14, bottom: 26, left: 60 },
      tooltip: {
        trigger: 'axis',
        formatter: (params: Array<{ axisValue: string; value: number }>) => {
          const point = params[0];
          if (!point) return '';
          return `${point.axisValue}<br/>淨資產：<b>${formatMinorCurrency(point.value, 'TWD')}</b>`;
        },
      },
      xAxis: {
        type: 'category',
        data: filteredSnapshots.map((s) => s.date.slice(5)),
        axisLabel: { color: axisColor, fontSize: 11 },
        axisLine: { lineStyle: { color: gridLineColor } },
      },
      yAxis: {
        type: 'value',
        scale: true,
        axisLabel: {
          color: axisColor,
          fontSize: 11,
          formatter: (val: number) => {
            if (Math.abs(val) >= 10_000) {
              return `${(val / 10_000).toFixed(1)}萬`;
            }
            return `${val}`;
          },
        },
        splitLine: { lineStyle: { color: gridLineColor } },
      },
      series: [
        {
          name: '淨資產',
          type: 'line',
          smooth: true,
          symbolSize: filteredSnapshots.length <= 2 ? 8 : 5,
          data: filteredSnapshots.map((s) => s.netWorthTwd),
          lineStyle: { color: '#0284c7', width: 2.5 },
          itemStyle: { color: '#0284c7' },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: 'rgba(2, 132, 199, 0.28)' },
              { offset: 1, color: 'rgba(2, 132, 199, 0.02)' },
            ]),
          },
        },
      ],
    });

    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [filteredSnapshots]);

  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">淨值走勢圖</h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            每日首次開啟自動記錄快照（已累計 {snapshots.length} 筆）
          </p>
        </div>

        <div className="flex rounded-lg bg-slate-100 p-0.5 text-[11px] dark:bg-slate-800">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setRange(opt.key)}
              className={cn(
                'rounded-md px-2 py-1 font-medium transition',
                range === opt.key
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-500 dark:text-slate-400',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {filteredSnapshots.length === 0 ? (
        <div className="flex h-44 items-center justify-center text-xs text-slate-500 dark:text-slate-400">
          尚無此區間的歷史快照資料
        </div>
      ) : (
        <div ref={chartRef} className="h-52 w-full" />
      )}
    </section>
  );
}
