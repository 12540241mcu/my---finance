import { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, SlidersHorizontal } from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { formatBpsPercent, formatMinorCurrency } from '@/domain/money';
import type {
  BudgetProgressItem,
  Category,
  MonthlyBudgetProgress,
} from '@/types/finance';

interface BudgetProgressRowProps {
  label: string;
  dotColor?: string | null;
  item: BudgetProgressItem;
  isTotal?: boolean;
}

export function BudgetProgressRow({
  label,
  dotColor,
  item,
  isTotal = false,
}: BudgetProgressRowProps) {
  const pctClamped = Math.min(100, Math.max(0, item.usageBps / 100));
  const isExceeded = item.status === 'exceeded';
  const isWarning = item.status === 'warning';

  const barClass = isExceeded
    ? 'bg-rose-600 dark:bg-rose-500'
    : isWarning
      ? 'bg-amber-500'
      : 'bg-neutral-950 dark:bg-neutral-100';

  const pctTextClass = isExceeded
    ? 'text-rose-600 dark:text-rose-400'
    : isWarning
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-neutral-700 dark:text-neutral-300';

  const remainingText =
    item.remainingMinor < 0
      ? `超支 ${formatMinorCurrency(Math.abs(item.remainingMinor), 'TWD')}`
      : item.remainingMinor === 0
        ? '已達上限（剩餘 NT$0）'
        : `剩餘 ${formatMinorCurrency(item.remainingMinor, 'TWD')}`;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex min-w-0 items-center gap-1.5">
          {dotColor && (
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: dotColor }}
            />
          )}
          <span
            className={cn(
              'truncate',
              isTotal
                ? 'font-bold text-neutral-950 dark:text-white'
                : 'font-medium text-neutral-800 dark:text-neutral-200',
            )}
          >
            {label}
          </span>
          {isExceeded && (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
              <AlertTriangle className="h-2.5 w-2.5" />
              超支
            </span>
          )}
          {isWarning && (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              達 80%
            </span>
          )}
        </div>

        <span className={cn('shrink-0 font-bold tabular-nums', pctTextClass)}>
          {formatBpsPercent(item.usageBps, 1)}
        </span>
      </div>

      {/* 進度條（含 80% 警示線標記） */}
      <div className="relative h-2 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
        <div
          className={cn('h-full rounded-full transition-all', barClass)}
          style={{ width: `${pctClamped}%` }}
        />
        <span
          aria-hidden="true"
          title="80% 警示線"
          className="pointer-events-none absolute top-0 bottom-0 left-[80%] w-px bg-neutral-400/50 dark:bg-neutral-500/50"
        />
      </div>

      <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums text-neutral-500 dark:text-neutral-400">
        <span>
          已花費{' '}
          <strong className="font-semibold text-neutral-800 dark:text-neutral-200">
            {formatMinorCurrency(item.spentMinor, 'TWD')}
          </strong>{' '}
          / {formatMinorCurrency(item.limitMinor, 'TWD')}
        </span>
        <span
          className={cn(
            isExceeded
              ? 'font-semibold text-rose-600 dark:text-rose-400'
              : isWarning
                ? 'font-medium text-amber-700 dark:text-amber-400'
                : '',
          )}
        >
          {remainingText}
        </span>
      </div>
    </div>
  );
}

interface BudgetProgressSectionProps {
  progress: MonthlyBudgetProgress;
  categories: readonly Category[];
  onOpenSettings: () => void;
  /** 首頁嵌入模式（無外框卡片、預設最多顯示 3 個重點分類） */
  compact?: boolean;
  /** 預設展開的分類數量 */
  defaultVisibleCategories?: number;
}

export function BudgetProgressSection({
  progress,
  categories,
  onOpenSettings,
  compact = false,
  defaultVisibleCategories = 3,
}: BudgetProgressSectionProps) {
  const [expanded, setExpanded] = useState(false);

  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  const visibleCategories =
    expanded || compact
      ? progress.categories.slice(0, compact ? defaultVisibleCategories : undefined)
      : progress.categories.slice(0, defaultVisibleCategories);

  const hiddenCount = progress.categories.length - visibleCategories.length;

  const content = (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
            {compact ? '本月預算進度' : `${progress.monthKey} 收支預算進度`}
          </p>
          {progress.source === 'default' && (
            <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
              預設模板
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-neutral-700 transition hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
        >
          <SlidersHorizontal className="h-3 w-3" />
          {progress.hasAnyBudget ? '調整預算' : '設定預算'}
        </button>
      </div>

      {!progress.hasAnyBudget ? (
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          尚未設定本月支出預算。設定總預算或各分類上限後，達 80% 將顯示警示、達 100% 觸發超支提醒。
        </p>
      ) : (
        <div className="space-y-3">
          {progress.total.status !== 'unset' && (
            <BudgetProgressRow
              label="本月總預算"
              item={progress.total}
              isTotal
            />
          )}

          {visibleCategories.length > 0 && (
            <div
              className={cn(
                'space-y-2.5',
                progress.total.status !== 'unset' &&
                  'border-t border-neutral-100 pt-2.5 dark:border-neutral-800',
              )}
            >
              {visibleCategories.map((item) => {
                const cat = categoryMap.get(item.key);
                return (
                  <BudgetProgressRow
                    key={item.key}
                    label={cat?.name ?? '已封存分類'}
                    dotColor={cat?.color ?? '#64748b'}
                    item={item}
                  />
                );
              })}
            </div>
          )}

          {!compact && progress.categories.length > defaultVisibleCategories && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="flex w-full items-center justify-center gap-1 rounded-xl bg-neutral-50 py-1.5 text-[11px] font-semibold text-neutral-600 transition hover:bg-neutral-100 dark:bg-neutral-800/60 dark:text-neutral-300 dark:hover:bg-neutral-800"
            >
              {expanded ? (
                <>
                  收合分類預算 <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  展開其餘 {hiddenCount} 個分類預算{' '}
                  <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          )}

          {compact && hiddenCount > 0 && (
            <p className="text-[11px] text-neutral-400 dark:text-neutral-500">
              尚有 {hiddenCount} 個分類預算，可至「記帳」頁檢視完整進度
            </p>
          )}
        </div>
      )}
    </div>
  );

  if (compact) {
    return (
      <div className="mt-3 border-t border-neutral-100 pt-3 dark:border-neutral-800">
        {content}
      </div>
    );
  }

  return <section className="wn-card rounded-2xl p-4">{content}</section>;
}
