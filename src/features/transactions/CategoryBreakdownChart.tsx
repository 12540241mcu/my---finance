import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { PieChart } from 'echarts/charts';
import { TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { formatMinorCurrency } from '@/domain/money';
import type { MinorUnit } from '@/types/finance';

echarts.use([PieChart, TooltipComponent, CanvasRenderer]);

export interface CategoryChartSlice {
  name: string;
  value: MinorUnit;
  color: string;
}

interface CategoryBreakdownChartProps {
  slices: CategoryChartSlice[];
  centerLabel: string;
  totalMinor: MinorUnit;
}

export function CategoryBreakdownChart({
  slices,
  centerLabel,
  totalMinor,
}: CategoryBreakdownChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = echarts.init(el);
    const isDark = document.documentElement.classList.contains('dark');

    chart.setOption({
      tooltip: {
        trigger: 'item',
        formatter: (params: { name: string; value: number; percent: number }) =>
          `${params.name}<br/>${formatMinorCurrency(params.value, 'TWD')} (${params.percent}%)`,
      },
      series: [
        {
          name: centerLabel,
          type: 'pie',
          radius: ['58%', '84%'],
          avoidLabelOverlap: true,
          itemStyle: {
            borderRadius: 6,
            borderColor: isDark ? '#141414' : '#ffffff',
            borderWidth: 2,
          },
          label: { show: false },
          data: slices.map((s) => ({
            name: s.name,
            value: s.value,
            itemStyle: { color: s.color },
          })),
        },
      ],
    });

    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [centerLabel, slices]);

  return (
    <div className="relative mx-auto h-56 w-full max-w-xs">
      <div ref={containerRef} className="h-full w-full" />
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
          {centerLabel}
        </span>
        <span className="mt-0.5 text-base font-bold tabular-nums text-neutral-900 dark:text-white">
          {formatMinorCurrency(totalMinor, 'TWD')}
        </span>
      </div>
    </div>
  );
}
