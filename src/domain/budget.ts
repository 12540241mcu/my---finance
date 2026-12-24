import type { MonthlyCashflowSummary } from '@/domain/balance';
import { assertIntegerMinor } from '@/domain/money';
import type {
  BasisPoints,
  BudgetProgressItem,
  BudgetStatus,
  MinorUnit,
  MonthlyBudgetDoc,
  MonthlyBudgetProgress,
} from '@/types/finance';

/** 預算警示門檻：80% = 8000 bps */
export const BUDGET_WARNING_BPS: BasisPoints = 8000;

/** 預算超支門檻：100% = 10000 bps */
export const BUDGET_EXCEEDED_BPS: BasisPoints = 10000;

const STATUS_SEVERITY_ORDER: Record<BudgetStatus, number> = {
  exceeded: 0,
  warning: 1,
  normal: 2,
  unset: 3,
};

/**
 * 計算單一預算項目（總預算或單一分類）的進度、剩餘金額與警戒狀態。
 * - 使用整數交叉乘法判斷 80% / 100% 門檻，避免浮點數邊界誤差。
 * - limitMinor <= 0 時視為 unset，不產生除以 0 或 NaN。
 */
export function evaluateBudgetProgressItem(
  key: string,
  limitMinor: MinorUnit,
  spentMinor: MinorUnit,
): BudgetProgressItem {
  assertIntegerMinor(limitMinor, 'limitMinor');
  assertIntegerMinor(spentMinor, 'spentMinor');

  const safeLimit = Math.max(0, limitMinor);
  const safeSpent = Math.max(0, spentMinor);

  if (safeLimit === 0) {
    return {
      key,
      limitMinor: 0,
      spentMinor: safeSpent,
      remainingMinor: -safeSpent,
      usageBps: 0,
      status: 'unset',
    };
  }

  const remainingMinor = safeLimit - safeSpent;
  const usageBps = Math.round((safeSpent / safeLimit) * 10000);

  let status: BudgetStatus = 'normal';
  if (safeSpent * 100 >= safeLimit * 100) {
    status = 'exceeded';
  } else if (safeSpent * 100 >= safeLimit * 80) {
    status = 'warning';
  }

  return {
    key,
    limitMinor: safeLimit,
    spentMinor: safeSpent,
    remainingMinor,
    usageBps,
    status,
  };
}

/**
 * 結合當月收支統計與預算設定，產出總預算與各分類預算進度。
 * 分類排序：超支（>=100%）→ 警示（>=80%）→ 正常，再依使用率與已花費降冪排序。
 */
export function calculateMonthlyBudgetProgress(
  monthlyCashflow: MonthlyCashflowSummary,
  budget: Pick<MonthlyBudgetDoc, 'totalBudgetMinor' | 'categoryBudgets'> | null,
  source: 'month' | 'default' | 'none',
): MonthlyBudgetProgress {
  const spentByCategory = new Map<string, MinorUnit>(
    monthlyCashflow.expenseByCategory.map((item) => [
      item.categoryId,
      item.amountTwd,
    ]),
  );

  const total = evaluateBudgetProgressItem(
    'total',
    budget?.totalBudgetMinor ?? 0,
    monthlyCashflow.expenseTwd,
  );

  const rawCategoryBudgets = budget?.categoryBudgets ?? {};
  const categories: BudgetProgressItem[] = Object.entries(rawCategoryBudgets)
    .filter(([, limit]) => Number.isSafeInteger(limit) && limit > 0)
    .map(([categoryId, limit]) =>
      evaluateBudgetProgressItem(
        categoryId,
        limit,
        spentByCategory.get(categoryId) ?? 0,
      ),
    )
    .sort(
      (a, b) =>
        STATUS_SEVERITY_ORDER[a.status] - STATUS_SEVERITY_ORDER[b.status] ||
        b.usageBps - a.usageBps ||
        b.spentMinor - a.spentMinor ||
        a.key.localeCompare(b.key),
    );

  const warningCategoryIds = categories
    .filter((item) => item.status === 'warning')
    .map((item) => item.key);
  const exceededCategoryIds = categories
    .filter((item) => item.status === 'exceeded')
    .map((item) => item.key);

  const hasAnyBudget = total.status !== 'unset' || categories.length > 0;

  return {
    monthKey: monthlyCashflow.monthKey,
    source: hasAnyBudget ? source : 'none',
    hasAnyBudget,
    total,
    categories,
    warningCategoryIds,
    exceededCategoryIds,
  };
}

/** 計算各分類預算上限總和（供表單提示與一鍵套用總預算使用） */
export function sumCategoryBudgetsMinor(
  categoryBudgets: Readonly<Record<string, MinorUnit>>,
): MinorUnit {
  let sum = 0;
  for (const val of Object.values(categoryBudgets)) {
    if (Number.isSafeInteger(val) && val > 0) {
      sum += val;
    }
  }
  return sum;
}
