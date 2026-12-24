import { describe, expect, it } from 'vitest';
import {
  calculateRebalanceSummary,
  DEFAULT_REBALANCE_THRESHOLD_BPS,
  validateAllocationTargets,
} from '@/domain';

describe('allocation 資產配置檢核與再平衡試算', () => {
  it('目標配置總和非 100% 時阻擋儲存', () => {
    const tooLow = validateAllocationTargets([
      { assetClass: 'tw_equity', label: '台股', targetBps: 5000 },
      { assetClass: 'cash', label: '現金', targetBps: 4500 },
    ]);
    expect(tooLow.valid).toBe(false);
    expect(tooLow.totalBps).toBe(9500);

    const exact = validateAllocationTargets([
      { assetClass: 'tw_equity', label: '台股', targetBps: 3333 },
      { assetClass: 'us_equity', label: '美股', targetBps: 3333 },
      { assetClass: 'bond', label: '債券', targetBps: 3334 },
    ]);
    expect(exact.valid).toBe(true);
    expect(exact.totalBps).toBe(10000);
  });

  it('偏離超過門檻（5 個百分點）觸發提醒並計算正確買賣金額', () => {
    const result = calculateRebalanceSummary(
      {
        tw_equity: 700000, // 70%（目標 60%，偏離 +10%）
        bond: 200000, // 20%（目標 30%，偏離 -10%）
        cash: 100000, // 10%（目標 10%，偏離 0%）
      },
      {
        items: [
          { assetClass: 'tw_equity', label: '台股', targetBps: 6000 },
          { assetClass: 'bond', label: '債券', targetBps: 3000 },
          { assetClass: 'cash', label: '現金', targetBps: 1000 },
        ],
        rebalanceThresholdBps: DEFAULT_REBALANCE_THRESHOLD_BPS,
      },
    );

    expect(result.totalAllocatedAssetsTwd).toBe(1000000);
    expect(result.hasAlert).toBe(true);

    const tw = result.buckets.find((b) => b.assetClass === 'tw_equity')!;
    const bond = result.buckets.find((b) => b.assetClass === 'bond')!;
    const cash = result.buckets.find((b) => b.assetClass === 'cash')!;

    expect(tw.driftBps).toBe(1000);
    expect(tw.rebalanceDeltaTwd).toBe(-100000); // 需賣出 10 萬
    expect(tw.isOverThreshold).toBe(true);

    expect(bond.driftBps).toBe(-1000);
    expect(bond.rebalanceDeltaTwd).toBe(100000); // 需買入 10 萬
    expect(bond.isOverThreshold).toBe(true);

    expect(cash.driftBps).toBe(0);
    expect(cash.rebalanceDeltaTwd).toBe(0);
    expect(cash.isOverThreshold).toBe(false);
  });

  it('偏離剛好等於門檻（5 個百分點）時不觸發「超過門檻」警示', () => {
    const result = calculateRebalanceSummary(
      {
        tw_equity: 650000,
        cash: 350000,
      },
      {
        items: [
          { assetClass: 'tw_equity', label: '台股', targetBps: 6000 },
          { assetClass: 'cash', label: '現金', targetBps: 4000 },
        ],
        rebalanceThresholdBps: 500,
      },
    );

    expect(result.hasAlert).toBe(false);
  });
});
