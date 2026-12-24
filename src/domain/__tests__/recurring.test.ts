import { describe, expect, it } from 'vitest';
import {
  buildRecurringTransactionId,
  collectDueRecurringOccurrences,
  computeDueDatesForRule,
  describeRecurringSchedule,
  getNextScheduledDate,
} from '@/domain/recurring';
import type { RecurringRule } from '@/types/finance';

const baseTs = { createdAt: 1700000000000, updatedAt: 1700000000000 };

function makeMonthlyRule(overrides: Partial<RecurringRule> = {}): RecurringRule {
  return {
    id: 'rule-rent',
    title: '房租',
    type: 'expense',
    amountMinor: 15000,
    currency: 'TWD',
    categoryId: 'cat-rent',
    accountId: 'acc-bank',
    frequency: 'monthly',
    dayOfMonth: 5,
    dayOfWeek: null,
    startDate: '2026-10-01',
    endDate: null,
    isActive: true,
    lastGeneratedDate: null,
    note: '固定房租',
    ...baseTs,
    ...overrides,
  };
}

function makeWeeklyRule(overrides: Partial<RecurringRule> = {}): RecurringRule {
  return {
    id: 'rule-gym',
    title: '每週健身課程',
    type: 'expense',
    amountMinor: 600,
    currency: 'TWD',
    categoryId: 'cat-health',
    accountId: 'acc-bank',
    frequency: 'weekly',
    dayOfMonth: null,
    dayOfWeek: 1, // 週一
    startDate: '2026-12-01', // 週二
    endDate: null,
    isActive: true,
    lastGeneratedDate: null,
    note: null,
    ...baseTs,
    ...overrides,
  };
}

describe('recurring 週期性收支排程與防重複計算', () => {
  it('每月規則正確計算多期到期日，並於更新 lastGeneratedDate 後不再重複產生', () => {
    const rule = makeMonthlyRule();
    expect(computeDueDatesForRule(rule, '2026-12-24')).toEqual([
      '2026-10-05',
      '2026-11-05',
      '2026-12-05',
    ]);

    const afterGen = makeMonthlyRule({ lastGeneratedDate: '2026-12-05' });
    expect(computeDueDatesForRule(afterGen, '2026-12-24')).toEqual([]);
    expect(getNextScheduledDate(afterGen)).toBe('2027-01-05');
  });

  it('每月 31 日規則遇到小月、平年 2 月與閏年 2 月時正確夾緊至月底', () => {
    const rule = makeMonthlyRule({
      dayOfMonth: 31,
      startDate: '2028-01-01',
      lastGeneratedDate: null,
    });
    expect(computeDueDatesForRule(rule, '2028-04-30')).toEqual([
      '2028-01-31',
      '2028-02-29', // 2028 閏年
      '2028-03-31',
      '2028-04-30',
    ]);

    const nonLeap = makeMonthlyRule({
      dayOfMonth: 31,
      startDate: '2026-01-31',
      lastGeneratedDate: '2026-01-31',
    });
    expect(computeDueDatesForRule(nonLeap, '2026-03-31')).toEqual([
      '2026-02-28',
      '2026-03-31',
    ]);
  });

  it('每週規則正確對齊星期幾並遵循 endDate 與 isActive', () => {
    // 2026-12-01 是週二，第一個週一是 2026-12-07
    const rule = makeWeeklyRule();
    expect(computeDueDatesForRule(rule, '2026-12-24')).toEqual([
      '2026-12-07',
      '2026-12-14',
      '2026-12-21',
    ]);

    const withEnd = makeWeeklyRule({ endDate: '2026-12-15' });
    expect(computeDueDatesForRule(withEnd, '2026-12-24')).toEqual([
      '2026-12-07',
      '2026-12-14',
    ]);

    const ended = makeWeeklyRule({
      endDate: '2026-12-15',
      lastGeneratedDate: '2026-12-14',
    });
    expect(getNextScheduledDate(ended)).toBeNull();

    const paused = makeWeeklyRule({ isActive: false });
    expect(computeDueDatesForRule(paused, '2026-12-24')).toEqual([]);
    expect(getNextScheduledDate(paused)).toBeNull();
  });

  it('彙整多條規則並產生確定性交易 ID 以確保冪等寫入', () => {
    const monthly = makeMonthlyRule({ startDate: '2026-12-01' });
    const weekly = makeWeeklyRule({ lastGeneratedDate: '2026-12-14' });

    const summary = collectDueRecurringOccurrences([monthly, weekly], '2026-12-24');
    expect(summary.totalCount).toBe(2);
    expect(summary.ruleCount).toBe(2);
    expect(summary.items.map((i) => i.dueDate)).toEqual([
      '2026-12-05',
      '2026-12-21',
    ]);
    expect(summary.items[0].deterministicTxId).toBe(
      buildRecurringTransactionId('rule-rent', '2026-12-05'),
    );
    expect(summary.items[0].deterministicTxId).toBe('rec_rule-rent_20261205');
    expect(describeRecurringSchedule(monthly)).toBe('每月 5 日');
    expect(describeRecurringSchedule(weekly)).toBe('每週一');
  });
});
