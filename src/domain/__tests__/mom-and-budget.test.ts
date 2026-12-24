import { describe, expect, it } from 'vitest';
import {
  BUDGET_EXCEEDED_BPS,
  BUDGET_WARNING_BPS,
  calculateMetricMom,
  calculateMonthlyBudgetProgress,
  calculateMonthlyCashflow,
  calculateMonthlyCashflowComparison,
  evaluateBudgetProgressItem,
  sumCategoryBudgetsMinor,
} from '@/domain';
import { shiftMonthKey, toBudgetKey } from '@/lib/date';
import { calculateNetWorthMomDelta } from '@/services/snapshots.service';
import type { NetWorthSnapshot, Transaction } from '@/types/finance';

const baseTs = { createdAt: 1700000000000, updatedAt: 1700000000000 };

describe('date 月份位移與預算鍵轉換', () => {
  it('正確處理跨年月份加減與 YYYYMM 鍵值', () => {
    expect(shiftMonthKey('2026-01', -1)).toBe('2025-12');
    expect(shiftMonthKey('2026-12', 1)).toBe('2027-01');
    expect(toBudgetKey('2026-12')).toBe('202612');
    expect(toBudgetKey('2026-01')).toBe('202601');
  });
});

describe('上月對比（Month-over-Month Comparison）', () => {
  it('當上期基準為 0 時回傳 deltaRate = null，絕不產生 NaN 或誤報 0%', () => {
    const res = calculateMetricMom(15000, 0);
    expect(res.deltaMinor).toBe(15000);
    expect(res.deltaRate).toBeNull();

    const zeroToZero = calculateMetricMom(0, 0);
    expect(zeroToZero.deltaMinor).toBe(0);
    expect(zeroToZero.deltaRate).toBeNull();
  });

  it('正確計算月收支對比與主要支出類別月增減', () => {
    const prevTxs: Transaction[] = [
      {
        id: 'p1',
        type: 'income',
        currency: 'TWD',
        accountId: 'acc-1',
        categoryId: 'cat-salary',
        amountMinor: 60000,
        date: '2026-11-05',
        monthKey: '2026-11',
        ...baseTs,
      },
      {
        id: 'p2',
        type: 'expense',
        currency: 'TWD',
        accountId: 'acc-1',
        categoryId: 'cat-food',
        amountMinor: 10000,
        date: '2026-11-10',
        monthKey: '2026-11',
        ...baseTs,
      },
      {
        id: 'p3',
        type: 'expense',
        currency: 'TWD',
        accountId: 'acc-1',
        categoryId: 'cat-travel',
        amountMinor: 5000,
        date: '2026-11-18',
        monthKey: '2026-11',
        ...baseTs,
      },
    ];

    const curTxs: Transaction[] = [
      {
        id: 'c1',
        type: 'income',
        currency: 'TWD',
        accountId: 'acc-1',
        categoryId: 'cat-salary',
        amountMinor: 66000,
        date: '2026-12-05',
        monthKey: '2026-12',
        ...baseTs,
      },
      {
        id: 'c2',
        type: 'expense',
        currency: 'TWD',
        accountId: 'acc-1',
        categoryId: 'cat-food',
        amountMinor: 12000,
        date: '2026-12-08',
        monthKey: '2026-12',
        ...baseTs,
      },
      {
        id: 'c3',
        type: 'expense',
        currency: 'TWD',
        accountId: 'acc-1',
        categoryId: 'cat-shop',
        amountMinor: 3000,
        date: '2026-12-12',
        monthKey: '2026-12',
        ...baseTs,
      },
    ];

    const prevSummary = calculateMonthlyCashflow(prevTxs, '2026-11', {});
    const curSummary = calculateMonthlyCashflow(curTxs, '2026-12', {});
    const cmp = calculateMonthlyCashflowComparison(curSummary, prevSummary);

    expect(cmp.hasPreviousMonthData).toBe(true);
    expect(cmp.income.deltaMinor).toBe(6000);
    expect(cmp.income.deltaRate).toBeCloseTo(0.1, 6);
    expect(cmp.expense.deltaMinor).toBe(0); // 15000 vs 15000
    expect(cmp.expense.deltaRate).toBe(0);
    expect(cmp.netCashflow.deltaMinor).toBe(6000); // 51000 vs 45000

    // 支出類別：food (+2000, +20%)、shop (+3000, null)、travel (-5000, -100%)
    expect(cmp.expenseCategoryChanges.map((c) => c.categoryId)).toEqual([
      'cat-food',
      'cat-shop',
      'cat-travel',
    ]);
    expect(cmp.expenseCategoryChanges[0].deltaMinor).toBe(2000);
    expect(cmp.expenseCategoryChanges[0].deltaRate).toBeCloseTo(0.2, 6);
    expect(cmp.expenseCategoryChanges[1].deltaMinor).toBe(3000);
    expect(cmp.expenseCategoryChanges[1].deltaRate).toBeNull();
    expect(cmp.expenseCategoryChanges[2].deltaMinor).toBe(-5000);
    expect(cmp.expenseCategoryChanges[2].deltaRate).toBeCloseTo(-1, 6);
  });

  it('淨資產快照無歷史資料時回傳 null；僅有近期快照時標記 isMonthSpan = false', () => {
    const todaySnap: NetWorthSnapshot = {
      dateKey: '20261224',
      date: '2026-12-24',
      netWorthTwd: 500000,
      totalAssetsTwd: 500000,
      totalLiabilitiesTwd: 0,
      byAssetClassTwd: { cash: 500000 },
      ...baseTs,
    };

    expect(calculateNetWorthMomDelta([todaySnap], 500000, '2026-12-24')).toBeNull();

    const yesterdaySnap: NetWorthSnapshot = {
      ...todaySnap,
      dateKey: '20261223',
      date: '2026-12-23',
      netWorthTwd: 480000,
      totalAssetsTwd: 480000,
    };
    const recentDelta = calculateNetWorthMomDelta(
      [yesterdaySnap, todaySnap],
      500000,
      '2026-12-24',
    );
    expect(recentDelta).not.toBeNull();
    expect(recentDelta!.isMonthSpan).toBe(false);
    expect(recentDelta!.deltaTwd).toBe(20000);

    const lastMonthSnap: NetWorthSnapshot = {
      ...todaySnap,
      dateKey: '20261124',
      date: '2026-11-24',
      netWorthTwd: 400000,
      totalAssetsTwd: 400000,
    };
    const monthDelta = calculateNetWorthMomDelta(
      [lastMonthSnap, yesterdaySnap, todaySnap],
      500000,
      '2026-12-24',
    );
    expect(monthDelta!.isMonthSpan).toBe(true);
    expect(monthDelta!.referenceDate).toBe('2026-11-24');
    expect(monthDelta!.deltaTwd).toBe(100000);
    expect(monthDelta!.deltaRate).toBeCloseTo(0.25, 6);
  });
});

describe('收支預算進度計算（80% 警示 / 100% 超支）', () => {
  it('精準判定 normal / warning (>=80%) / exceeded (>=100%) / unset 邊界', () => {
    expect(BUDGET_WARNING_BPS).toBe(8000);
    expect(BUDGET_EXCEEDED_BPS).toBe(10000);

    const under80 = evaluateBudgetProgressItem('cat-a', 10000, 7999);
    expect(under80.status).toBe('normal');
    expect(under80.remainingMinor).toBe(2001);

    const exact80 = evaluateBudgetProgressItem('cat-b', 10000, 8000);
    expect(exact80.status).toBe('warning');
    expect(exact80.usageBps).toBe(8000);
    expect(exact80.remainingMinor).toBe(2000);

    const exact100 = evaluateBudgetProgressItem('cat-c', 10000, 10000);
    expect(exact100.status).toBe('exceeded');
    expect(exact100.usageBps).toBe(10000);
    expect(exact100.remainingMinor).toBe(0);

    const over100 = evaluateBudgetProgressItem('cat-d', 10000, 12500);
    expect(over100.status).toBe('exceeded');
    expect(over100.usageBps).toBe(12500);
    expect(over100.remainingMinor).toBe(-2500);

    const unset = evaluateBudgetProgressItem('total', 0, 5000);
    expect(unset.status).toBe('unset');
    expect(unset.usageBps).toBe(0);
  });

  it('正確彙整總預算與各分類進度並依警戒程度排序', () => {
    const txs: Transaction[] = [
      {
        id: 't1',
        type: 'expense',
        currency: 'TWD',
        accountId: 'acc-1',
        categoryId: 'cat-food',
        amountMinor: 11000,
        date: '2026-12-03',
        monthKey: '2026-12',
        ...baseTs,
      },
      {
        id: 't2',
        type: 'expense',
        currency: 'TWD',
        accountId: 'acc-1',
        categoryId: 'cat-transport',
        amountMinor: 4200,
        date: '2026-12-04',
        monthKey: '2026-12',
        ...baseTs,
      },
      {
        id: 't3',
        type: 'expense',
        currency: 'TWD',
        accountId: 'acc-1',
        categoryId: 'cat-fun',
        amountMinor: 1000,
        date: '2026-12-05',
        monthKey: '2026-12',
        ...baseTs,
      },
    ];

    const summary = calculateMonthlyCashflow(txs, '2026-12', {});
    const progress = calculateMonthlyBudgetProgress(
      summary,
      {
        totalBudgetMinor: 20000,
        categoryBudgets: {
          'cat-fun': 5000, // 20% normal
          'cat-transport': 5000, // 84% warning
          'cat-food': 10000, // 110% exceeded
        },
      },
      'month',
    );

    expect(progress.hasAnyBudget).toBe(true);
    expect(progress.total.status).toBe('warning'); // 16200 / 20000 = 81%
    expect(progress.total.usageBps).toBe(8100);
    expect(progress.categories.map((c) => c.key)).toEqual([
      'cat-food',
      'cat-transport',
      'cat-fun',
    ]);
    expect(progress.exceededCategoryIds).toEqual(['cat-food']);
    expect(progress.warningCategoryIds).toEqual(['cat-transport']);
    expect(sumCategoryBudgetsMinor({ a: 3000, b: 2500, c: 0 })).toBe(5500);
  });
});
