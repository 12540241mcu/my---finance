import { describe, expect, it } from 'vitest';
import { calculateXirr } from '@/domain';
import { daysBetweenIsoDates } from '@/lib/date';
import type { XirrCashFlow } from '@/types/finance';

/** 驗證求出的 XIRR 滿足折現淨現值 NPV(r) = 0 */
function computeNpv(rate: number, flows: readonly XirrCashFlow[]): number {
  const sorted = [...flows].sort((a, b) => a.date.localeCompare(b.date));
  const startDate = sorted[0].date;
  return sorted.reduce((acc, cf) => {
    const years = daysBetweenIsoDates(startDate, cf.date) / 365;
    return acc + cf.amountMinor / (1 + rate) ** years;
  }, 0);
}

describe('xirr 資金加權年化報酬率', () => {
  it('標準一年期 10% 報酬誤差小於 0.01 個百分點', () => {
    const flows: XirrCashFlow[] = [
      { date: '2025-01-01', amountMinor: -100000 },
      { date: '2026-01-01', amountMinor: 110000 },
    ];
    const rate = calculateXirr(flows);
    expect(rate).not.toBeNull();
    expect(Math.abs(rate! - 0.1)).toBeLessThan(0.0001);
  });

  it('不定期多筆投入與配息：與 Excel XIRR 基準值一致（誤差 < 0.01 個百分點）', () => {
    // 經典 Excel XIRR 範例現金流（放大 100 倍以整數表達）
    // -10000 (2008-01-01), +2750 (2008-03-01), +4250 (2008-10-30), +3250 (2009-02-15), +2750 (2009-04-01)
    // Excel 官方文件基準值：37.33625335% (0.3733625335)
    const flows: XirrCashFlow[] = [
      { date: '2008-01-01', amountMinor: -10000 },
      { date: '2008-03-01', amountMinor: 2750 },
      { date: '2008-10-30', amountMinor: 4250 },
      { date: '2009-02-15', amountMinor: 3250 },
      { date: '2009-04-01', amountMinor: 2750 },
    ];

    const rate = calculateXirr(flows);
    expect(rate).not.toBeNull();
    expect(Math.abs(rate! - 0.3733625335)).toBeLessThan(0.0001);
    expect(Math.abs(computeNpv(rate!, flows))).toBeLessThan(1e-4);
  });

  it('虧損情境（負報酬）也能準確收斂', () => {
    const flows: XirrCashFlow[] = [
      { date: '2025-01-01', amountMinor: -100000 },
      { date: '2025-07-02', amountMinor: -50000 },
      { date: '2026-01-01', amountMinor: 120000 },
    ];
    const rate = calculateXirr(flows);
    expect(rate).not.toBeNull();
    expect(rate!).toBeLessThan(0);
    expect(Math.abs(computeNpv(rate!, flows))).toBeLessThan(1e-4);
  });

  it('單向現金流或同日現金流回傳 null', () => {
    expect(
      calculateXirr([
        { date: '2026-01-01', amountMinor: -10000 },
        { date: '2026-06-01', amountMinor: -20000 },
      ]),
    ).toBeNull();

    expect(
      calculateXirr([
        { date: '2026-01-01', amountMinor: -10000 },
        { date: '2026-01-01', amountMinor: 12000 },
      ]),
    ).toBeNull();
  });
});
