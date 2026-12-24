import { describe, expect, it } from 'vitest';
import {
  calculateRebalanceSimulation,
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

  it('新增投入金額（只買不賣）優先補足低配類別，總買入嚴格等於加碼金額且零賣出', () => {
    const sim = calculateRebalanceSimulation({
      actualByClassTwd: {
        tw_equity: 700000, // 70%（目標 60%，超配）
        bond: 200000, // 20%（目標 30%，低配）
        cash: 100000, // 10%（目標 10%）
      },
      targetDoc: {
        items: [
          { assetClass: 'tw_equity', label: '台股', targetBps: 6000 },
          { assetClass: 'bond', label: '債券', targetBps: 3000 },
          { assetClass: 'cash', label: '現金', targetBps: 1000 },
        ],
        rebalanceThresholdBps: DEFAULT_REBALANCE_THRESHOLD_BPS,
      },
      mode: 'contribution',
      contributionTwd: 100000,
      strategy: 'buy_only',
    });

    // 總資產 1,000,000 + 100,000 = 1,100,000
    // 理想目標：tw_equity 660,000 (已有 700,000 -> 缺口 0)、bond 330,000 (缺口 130,000)、cash 110,000 (缺口 10,000)
    // 總缺口 140,000 > 加碼 100,000 -> 按缺口比例分配 100,000，不賣出台股
    expect(sim.projectedTotalTwd).toBe(1100000);
    expect(sim.totalBuyTwd).toBe(100000);
    expect(sim.totalSellTwd).toBe(0);

    const tw = sim.buckets.find((b) => b.assetClass === 'tw_equity')!;
    const bond = sim.buckets.find((b) => b.assetClass === 'bond')!;
    const cash = sim.buckets.find((b) => b.assetClass === 'cash')!;

    expect(tw.suggestedDeltaTwd).toBe(0);
    expect(bond.suggestedDeltaTwd + cash.suggestedDeltaTwd).toBe(100000);
    expect(bond.suggestedDeltaTwd).toBeGreaterThan(cash.suggestedDeltaTwd);
    expect(tw.projectedBps).toBe(Math.round((700000 / 1100000) * 10000));
  });

  it('新增投入金額（完整再平衡）同步買賣使預估比例貼齊目標且無整數尾差', () => {
    const sim = calculateRebalanceSimulation({
      actualByClassTwd: {
        tw_equity: 700000,
        bond: 200000,
        cash: 100000,
      },
      targetDoc: {
        items: [
          { assetClass: 'tw_equity', label: '台股', targetBps: 3333 },
          { assetClass: 'bond', label: '債券', targetBps: 3333 },
          { assetClass: 'cash', label: '現金', targetBps: 3334 },
        ],
        rebalanceThresholdBps: DEFAULT_REBALANCE_THRESHOLD_BPS,
      },
      mode: 'contribution',
      contributionTwd: 50000,
      strategy: 'full_rebalance',
    });

    expect(sim.projectedTotalTwd).toBe(1050000);
    const sumProjected = sim.buckets.reduce((s, b) => s + b.projectedValueTwd, 0);
    expect(sumProjected).toBe(1050000);
    expect(sim.totalBuyTwd - sim.totalSellTwd).toBe(50000);
    expect(sim.projectedHasAlert).toBe(false);
  });
});
