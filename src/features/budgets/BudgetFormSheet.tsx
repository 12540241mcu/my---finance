import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Copy, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { ModalSheet } from '@/components/ui/ModalSheet';
import { sumCategoryBudgetsMinor } from '@/domain/budget';
import { formatMinorCurrency } from '@/domain/money';
import { shiftMonthKey } from '@/lib/date';
import {
  useDefaultBudget,
  useDeleteMonthlyBudget,
  useMonthlyBudget,
  useSaveMonthlyBudget,
} from '@/services/budgets.service';
import type { Category, MinorUnit, MonthKey } from '@/types/finance';

interface BudgetFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  monthKey: MonthKey;
  categories: readonly Category[];
}

function parseNonNegIntInput(raw: string): MinorUnit {
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) return -1;
  return Math.round(parsed);
}

export function BudgetFormSheet({
  open,
  onOpenChange,
  monthKey,
  categories,
}: BudgetFormSheetProps) {
  const prevMonthKey = useMemo(() => shiftMonthKey(monthKey, -1), [monthKey]);

  const { data: monthBudget } = useMonthlyBudget(monthKey);
  const { data: prevMonthBudget } = useMonthlyBudget(prevMonthKey);
  const { data: defaultBudget } = useDefaultBudget();

  const saveMutation = useSaveMonthlyBudget();
  const deleteMutation = useDeleteMonthlyBudget();

  const [totalText, setTotalText] = useState('');
  const [catInputs, setCatInputs] = useState<Record<string, string>>({});
  const [alsoSaveAsDefault, setAlsoSaveAsDefault] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const expenseCategories = useMemo(() => {
    const active = categories.filter(
      (c) => c.kind === 'expense' && !c.isArchived,
    );
    const savedIds = new Set([
      ...Object.keys(monthBudget?.categoryBudgets ?? {}),
      ...Object.keys(defaultBudget?.categoryBudgets ?? {}),
    ]);
    const archivedWithBudget = categories.filter(
      (c) => c.kind === 'expense' && c.isArchived && savedIds.has(c.id),
    );
    return [...active, ...archivedWithBudget];
  }, [categories, defaultBudget?.categoryBudgets, monthBudget?.categoryBudgets]);

  // 開啟抽屜或切換月份時載入既有設定（優先當月，其次預設模板）
  useEffect(() => {
    if (!open) return;
    const sourceDoc = monthBudget ?? defaultBudget;
    setTotalText(
      sourceDoc && sourceDoc.totalBudgetMinor > 0
        ? String(sourceDoc.totalBudgetMinor)
        : '',
    );
    const nextCatInputs: Record<string, string> = {};
    if (sourceDoc) {
      for (const [catId, val] of Object.entries(sourceDoc.categoryBudgets)) {
        if (val > 0) {
          nextCatInputs[catId] = String(val);
        }
      }
    }
    setCatInputs(nextCatInputs);
    setAlsoSaveAsDefault(false);
    setFeedback(null);
    setErrorMsg(null);
  }, [defaultBudget, monthBudget, monthKey, open]);

  const parsedCategoryBudgets = useMemo(() => {
    const out: Record<string, MinorUnit> = {};
    for (const [catId, raw] of Object.entries(catInputs)) {
      const val = parseNonNegIntInput(raw);
      if (val > 0) {
        out[catId] = val;
      }
    }
    return out;
  }, [catInputs]);

  const categorySumMinor = useMemo(
    () => sumCategoryBudgetsMinor(parsedCategoryBudgets),
    [parsedCategoryBudgets],
  );

  const parsedTotalMinor = parseNonNegIntInput(totalText);

  const applyFromTemplate = (
    source: { totalBudgetMinor: MinorUnit; categoryBudgets: Record<string, MinorUnit> },
    label: string,
  ) => {
    setTotalText(
      source.totalBudgetMinor > 0 ? String(source.totalBudgetMinor) : '',
    );
    const next: Record<string, string> = {};
    for (const [catId, val] of Object.entries(source.categoryBudgets)) {
      if (val > 0) next[catId] = String(val);
    }
    setCatInputs(next);
    setFeedback(`已套用${label}，確認後請點「儲存預算」。`);
    setErrorMsg(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedback(null);

    if (parsedTotalMinor < 0) {
      setErrorMsg('每月總預算請輸入大於或等於 0 的整數金額');
      return;
    }

    for (const [catId, raw] of Object.entries(catInputs)) {
      if (parseNonNegIntInput(raw) < 0) {
        const catName =
          expenseCategories.find((c) => c.id === catId)?.name ?? '分類';
        setErrorMsg(`「${catName}」預算請輸入有效非負整數`);
        return;
      }
    }

    try {
      await saveMutation.mutateAsync({
        monthKey,
        totalBudgetMinor: parsedTotalMinor,
        categoryBudgets: parsedCategoryBudgets,
        alsoSaveAsDefault,
      });
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '儲存預算失敗');
    }
  };

  const handleDeleteMonthOverride = async () => {
    setErrorMsg(null);
    try {
      await deleteMutation.mutateAsync(monthKey);
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '刪除當月預算失敗');
    }
  };

  const isBusy = saveMutation.isPending || deleteMutation.isPending;

  return (
    <ModalSheet
      open={open}
      onOpenChange={onOpenChange}
      title={`${monthKey} 收支預算設定`}
      description="金額皆以新台幣整數（元）儲存。使用率達 80% 顯示警示，達 100% 顯示超支提醒。"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* 快速套用工具列：複製上月 / 套用預設 */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!prevMonthBudget}
            onClick={() => {
              if (prevMonthBudget) {
                applyFromTemplate(prevMonthBudget, `上月（${prevMonthKey}）預算`);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs font-semibold text-neutral-800 transition hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
          >
            <Copy className="h-3.5 w-3.5" />
            {prevMonthBudget
              ? `複製上月（${prevMonthKey}）`
              : `上月（${prevMonthKey}）無預算`}
          </button>

          {defaultBudget && (
            <button
              type="button"
              onClick={() => applyFromTemplate(defaultBudget, '每月預設預算')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs font-semibold text-neutral-800 transition hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              套用預設模板
            </button>
          )}
        </div>

        {feedback && (
          <p className="rounded-xl bg-neutral-100 px-3 py-2 text-xs text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
            {feedback}
          </p>
        )}

        {errorMsg && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
            {errorMsg}
          </p>
        )}

        {/* 每月總預算 */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="budget-total-input"
              className="text-xs font-semibold text-neutral-800 dark:text-neutral-200"
            >
              每月總支出預算（TWD）
            </label>
            {categorySumMinor > 0 && categorySumMinor !== parsedTotalMinor && (
              <button
                type="button"
                onClick={() => setTotalText(String(categorySumMinor))}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-neutral-700 underline underline-offset-2 hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-white"
              >
                <Sparkles className="h-3 w-3" />
                帶入分類加總（{formatMinorCurrency(categorySumMinor, 'TWD')}）
              </button>
            )}
          </div>

          <div className="relative">
            <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-xs font-semibold text-neutral-400">
              NT$
            </span>
            <input
              id="budget-total-input"
              type="text"
              inputMode="numeric"
              value={totalText}
              onChange={(e) =>
                setTotalText(e.target.value.replace(/[^\d]/g, ''))
              }
              placeholder="0（留空代表不設總上限）"
              className="w-full rounded-xl border border-neutral-200 bg-white py-2.5 pr-3 pl-11 text-sm font-semibold tabular-nums outline-none focus:border-neutral-950 dark:border-neutral-700 dark:bg-neutral-900 dark:focus:border-white"
            />
          </div>
        </div>

        {/* 各支出分類預算 */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-neutral-800 dark:text-neutral-200">
              各支出分類預算（選填）
            </span>
            <span className="tabular-nums text-neutral-500 dark:text-neutral-400">
              分類加總：{formatMinorCurrency(categorySumMinor, 'TWD')}
            </span>
          </div>

          {expenseCategories.length === 0 ? (
            <p className="rounded-xl border border-dashed border-neutral-200 p-3 text-center text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
              尚無支出分類，請先至「更多 → 類別管理」新增支出分類。
            </p>
          ) : (
            <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
              {expenseCategories.map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-neutral-100 bg-neutral-50/70 px-3 py-2 dark:border-neutral-800 dark:bg-neutral-900/60"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: cat.color ?? '#64748b' }}
                    />
                    <span className="truncate text-xs font-medium text-neutral-800 dark:text-neutral-200">
                      {cat.name}
                      {cat.isArchived ? '（已封存）' : ''}
                    </span>
                  </div>

                  <div className="relative w-32 shrink-0">
                    <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[11px] text-neutral-400">
                      NT$
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label={`${cat.name}預算`}
                      value={catInputs[cat.id] ?? ''}
                      onChange={(e) => {
                        const clean = e.target.value.replace(/[^\d]/g, '');
                        setCatInputs((prev) => ({ ...prev, [cat.id]: clean }));
                      }}
                      placeholder="未設定"
                      className="w-full rounded-lg border border-neutral-200 bg-white py-1.5 pr-2.5 pl-9 text-right text-xs font-semibold tabular-nums outline-none focus:border-neutral-950 dark:border-neutral-700 dark:bg-neutral-950 dark:focus:border-white"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 同步儲存為每月預設值 */}
        <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-neutral-200/80 bg-neutral-50/80 p-3 text-xs dark:border-neutral-800 dark:bg-neutral-900/60">
          <input
            type="checkbox"
            checked={alsoSaveAsDefault}
            onChange={(e) => setAlsoSaveAsDefault(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-neutral-300 accent-neutral-950 dark:accent-white"
          />
          <span className="text-neutral-700 dark:text-neutral-300">
            <strong className="font-semibold text-neutral-950 dark:text-white">
              同時設為每月預設預算
            </strong>
            <br />
            <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
              尚未單獨設定預算的新月份將自動套用此組上限。
            </span>
          </span>
        </label>

        {/* 操作按鈕 */}
        <div className="flex items-center justify-between gap-2 pt-1">
          {monthBudget ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={handleDeleteMonthOverride}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-3 py-2.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/30"
            >
              <Trash2 className="h-3.5 w-3.5" />
              清除本月設定
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onOpenChange(false)}
              className="rounded-xl border border-neutral-200 px-4 py-2.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={isBusy}
              className="rounded-xl bg-neutral-950 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
            >
              {saveMutation.isPending ? '儲存中...' : '儲存預算'}
            </button>
          </div>
        </div>
      </form>
    </ModalSheet>
  );
}
