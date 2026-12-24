import { assertIntegerMinor } from '@/domain/money';
import type {
  AllocationBucketSummary,
  AllocationTargetDoc,
  AllocationTargetItem,
  AssetClass,
  BasisPoints,
  ContributionRebalanceStrategy,
  MinorUnit,
  RebalanceSimulationBucket,
  RebalanceSimulationMode,
  RebalanceSimulationResult,
  RebalanceSummary,
} from '@/types/finance';

export const TARGET_TOTAL_BPS: BasisPoints = 10000;
export const DEFAULT_REBALANCE_THRESHOLD_BPS: BasisPoints = 500; // 5 個百分點

export const ASSET_CLASS_DEFAULT_LABELS: Readonly<Record<AssetClass, string>> = {
  cash: '現金與存款',
  tw_equity: '台股',
  us_equity: '美股',
  bond: '債券',
  etf: 'ETF',
  fund: '基金',
  fx: '外幣',
  real_estate: '不動產',
  other: '其他資產',
};

export interface AllocationValidationResult {
  valid: boolean;
  totalBps: BasisPoints;
  /** TARGET_TOTAL_BPS - totalBps（正數代表尚差，負數代表超出） */
  diffBps: BasisPoints;
  error?: string;
}

/**
 * F4 目標配置比例驗證：
 * - 至少包含一項資產類別
 * - 不可重複資產類別
 * - 每項皆須為非負整數基點
 * - 總和必須嚴格等於 10000 bps（100%），否則阻擋儲存
 */
export function validateAllocationTargets(
  items: readonly AllocationTargetItem[],
): AllocationValidationResult {
  if (items.length === 0) {
    return {
      valid: false,
      totalBps: 0,
      diffBps: TARGET_TOTAL_BPS,
      error: '請至少設定一項資產配置類別',
    };
  }

  const seen = new Set<AssetClass>();
  let totalBps = 0;

  for (const item of items) {
    if (seen.has(item.assetClass)) {
      return {
        valid: false,
        totalBps,
        diffBps: TARGET_TOTAL_BPS - totalBps,
        error: `資產類別「${item.label || item.assetClass}」重複設定`,
      };
    }
    seen.add(item.assetClass);

    if (!Number.isSafeInteger(item.targetBps) || item.targetBps < 0) {
      return {
        valid: false,
        totalBps,
        diffBps: TARGET_TOTAL_BPS - totalBps,
        error: `資產類別「${item.label || item.assetClass}」目標比例必須為非負整數基點`,
      };
    }
    totalBps += item.targetBps;
  }

  const diffBps = TARGET_TOTAL_BPS - totalBps;
  if (totalBps !== TARGET_TOTAL_BPS) {
    const diffDesc =
      diffBps > 0
        ? `尚差 ${(diffBps / 100).toFixed(2)}%`
        : `超出 ${(Math.abs(diffBps) / 100).toFixed(2)}%`;
    return {
      valid: false,
      totalBps,
      diffBps,
      error: `目標配置總和必須為 100%（目前為 ${(totalBps / 100).toFixed(2)}%，${diffDesc}）`,
    };
  }

  return { valid: true, totalBps, diffBps: 0 };
}

/**
 * 最大餘額法（Largest Remainder Method）：
 * 將整數 totalAmount 按 weights 分配為整數陣列，保證總和嚴格等於 totalAmount，無浮點尾差。
 */
function distributeIntegerByWeights(
  totalAmount: MinorUnit,
  weights: readonly number[],
): MinorUnit[] {
  assertIntegerMinor(totalAmount, 'totalAmount');
  if (weights.length === 0 || totalAmount === 0) {
    return weights.map(() => 0);
  }

  const totalWeight = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  if (totalWeight <= 0) {
    return weights.map(() => 0);
  }

  const rawAllocations = weights.map((w, index) => {
    const exact = (totalAmount * Math.max(0, w)) / totalWeight;
    const floored = Math.floor(exact);
    return {
      index,
      floored,
      remainder: exact - floored,
    };
  });

  const allocatedSum = rawAllocations.reduce((sum, a) => sum + a.floored, 0);
  let leftover = totalAmount - allocatedSum;

  const sortedByRemainder = [...rawAllocations].sort(
    (a, b) => b.remainder - a.remainder || a.index - b.index,
  );

  const result = rawAllocations.map((a) => a.floored);
  for (let i = 0; i < sortedByRemainder.length && leftover > 0; i += 1) {
    result[sortedByRemainder[i].index] += 1;
    leftover -= 1;
  }

  return result;
}

/**
 * F4 資產配置偏離與再平衡試算：
 * - 計算每個資產類別的實際比例、偏離百分點（bps）與再平衡所需買入（正）/賣出（負）金額
 * - 當任一類別 |driftBps| > thresholdBps（預設 500 bps = 5 個百分點）時觸發 hasAlert = true
 * - 僅計算金額，不推薦任何個股或標的
 */
export function calculateRebalanceSummary(
  actualByClassTwd: Readonly<Partial<Record<AssetClass, MinorUnit>>>,
  targetDoc: Pick<AllocationTargetDoc, 'items' | 'rebalanceThresholdBps'>,
): RebalanceSummary {
  const validation = validateAllocationTargets(targetDoc.items);
  if (!validation.valid) {
    throw new Error(validation.error ?? '目標配置總和必須為 100%');
  }

  const targetClassSet = new Set(targetDoc.items.map((item) => item.assetClass));

  // 將已列入目標的資產與未列入目標但有正餘額的資產一併納入分母，真實反映實際比例
  const extraClasses: AssetClass[] = [];
  let totalAllocatedAssetsTwd = 0;

  for (const item of targetDoc.items) {
    const val = Math.max(0, actualByClassTwd[item.assetClass] ?? 0);
    totalAllocatedAssetsTwd += val;
  }

  for (const [key, rawVal] of Object.entries(actualByClassTwd)) {
    const assetClass = key as AssetClass;
    const val = Math.max(0, rawVal ?? 0);
    if (!targetClassSet.has(assetClass) && val > 0) {
      extraClasses.push(assetClass);
      totalAllocatedAssetsTwd += val;
    }
  }

  const thresholdBps = targetDoc.rebalanceThresholdBps;
  const targetValues = distributeIntegerByWeights(
    totalAllocatedAssetsTwd,
    targetDoc.items.map((item) => item.targetBps),
  );

  const buckets: AllocationBucketSummary[] = [];

  for (let i = 0; i < targetDoc.items.length; i += 1) {
    const item = targetDoc.items[i];
    const actualValueTwd = Math.max(0, actualByClassTwd[item.assetClass] ?? 0);
    const actualBps =
      totalAllocatedAssetsTwd > 0
        ? Math.round((actualValueTwd / totalAllocatedAssetsTwd) * TARGET_TOTAL_BPS)
        : 0;
    const driftBps = actualBps - item.targetBps;
    const targetValueTwd = targetValues[i];
    const rebalanceDeltaTwd = targetValueTwd - actualValueTwd;
    const isOverThreshold =
      totalAllocatedAssetsTwd > 0 && Math.abs(driftBps) > thresholdBps;

    buckets.push({
      assetClass: item.assetClass,
      label: item.label,
      actualValueTwd,
      actualBps,
      targetBps: item.targetBps,
      driftBps,
      rebalanceDeltaTwd,
      isOverThreshold,
    });
  }

  for (const assetClass of extraClasses) {
    const actualValueTwd = Math.max(0, actualByClassTwd[assetClass] ?? 0);
    const actualBps =
      totalAllocatedAssetsTwd > 0
        ? Math.round((actualValueTwd / totalAllocatedAssetsTwd) * TARGET_TOTAL_BPS)
        : 0;
    const driftBps = actualBps;
    buckets.push({
      assetClass,
      label: ASSET_CLASS_DEFAULT_LABELS[assetClass] ?? assetClass,
      actualValueTwd,
      actualBps,
      targetBps: 0,
      driftBps,
      rebalanceDeltaTwd: -actualValueTwd,
      isOverThreshold:
        totalAllocatedAssetsTwd > 0 && Math.abs(driftBps) > thresholdBps,
    });
  }

  return {
    totalAllocatedAssetsTwd,
    thresholdBps,
    hasAlert: buckets.some((b) => b.isOverThreshold),
    buckets,
  };
}

export interface RebalanceSimulationInput {
  actualByClassTwd: Readonly<Partial<Record<AssetClass, MinorUnit>>>;
  targetDoc: Pick<AllocationTargetDoc, 'items' | 'rebalanceThresholdBps'>;
  mode: RebalanceSimulationMode;
  /** 新增投入金額（TWD 非負整數元）；mode === 'existing' 時自動視為 0 */
  contributionTwd?: MinorUnit;
  /** mode === 'contribution' 時的策略（預設 buy_only：優先補足低配、不賣出既有資產） */
  strategy?: ContributionRebalanceStrategy;
}

/**
 * 再平衡預覽計算器（純函式，不修改任何真實交易）：
 * - existing：以現有總資產再平衡（買入總額 === 賣出總額）
 * - contribution + buy_only：單筆加碼只買不賣，優先補足低配缺口，剩餘依目標比例分配
 * - contribution + full_rebalance：單筆加碼並同步買賣，使調整後完全貼合目標比例
 */
export function calculateRebalanceSimulation(
  input: RebalanceSimulationInput,
): RebalanceSimulationResult {
  const {
    actualByClassTwd,
    targetDoc,
    mode,
    strategy = 'buy_only',
  } = input;

  const baseSummary = calculateRebalanceSummary(actualByClassTwd, targetDoc);
  const rawContribution =
    mode === 'contribution' ? Math.max(0, Math.round(input.contributionTwd ?? 0)) : 0;
  assertIntegerMinor(rawContribution, 'contributionTwd');

  const currentTotalTwd = baseSummary.totalAllocatedAssetsTwd;
  const projectedTotalTwd = currentTotalTwd + rawContribution;
  const thresholdBps = baseSummary.thresholdBps;

  // 計算理想目標金額（總和嚴格等於 projectedTotalTwd）
  const idealTargets = distributeIntegerByWeights(
    projectedTotalTwd,
    baseSummary.buckets.map((b) => b.targetBps),
  );

  let suggestedDeltas: MinorUnit[];

  if (mode === 'existing' || strategy === 'full_rebalance') {
    suggestedDeltas = baseSummary.buckets.map(
      (b, idx) => idealTargets[idx] - b.actualValueTwd,
    );
  } else {
    // contribution + buy_only：僅分配新增資金（不產生賣出建議）
    const shortfalls = baseSummary.buckets.map((b, idx) =>
      Math.max(0, idealTargets[idx] - b.actualValueTwd),
    );
    const totalShortfall = shortfalls.reduce((sum, s) => sum + s, 0);

    if (rawContribution === 0) {
      suggestedDeltas = baseSummary.buckets.map(() => 0);
    } else if (totalShortfall === 0) {
      suggestedDeltas = distributeIntegerByWeights(
        rawContribution,
        baseSummary.buckets.map((b) => b.targetBps),
      );
    } else if (totalShortfall <= rawContribution) {
      const surplus = rawContribution - totalShortfall;
      const surplusAlloc = distributeIntegerByWeights(
        surplus,
        baseSummary.buckets.map((b) => b.targetBps),
      );
      suggestedDeltas = shortfalls.map((sf, idx) => sf + surplusAlloc[idx]);
    } else {
      suggestedDeltas = distributeIntegerByWeights(rawContribution, shortfalls);
    }
  }

  let totalBuyTwd = 0;
  let totalSellTwd = 0;

  const buckets: RebalanceSimulationBucket[] = baseSummary.buckets.map(
    (bucket, idx) => {
      const suggestedDeltaTwd = suggestedDeltas[idx];
      if (suggestedDeltaTwd > 0) totalBuyTwd += suggestedDeltaTwd;
      if (suggestedDeltaTwd < 0) totalSellTwd += Math.abs(suggestedDeltaTwd);

      const projectedValueTwd = bucket.actualValueTwd + suggestedDeltaTwd;
      const projectedBps =
        projectedTotalTwd > 0
          ? Math.round((projectedValueTwd / projectedTotalTwd) * TARGET_TOTAL_BPS)
          : 0;
      const projectedDriftBps = projectedBps - bucket.targetBps;
      const projectedIsOverThreshold =
        projectedTotalTwd > 0 && Math.abs(projectedDriftBps) > thresholdBps;

      return {
        ...bucket,
        suggestedDeltaTwd,
        projectedValueTwd,
        projectedBps,
        projectedDriftBps,
        projectedIsOverThreshold,
      };
    },
  );

  return {
    mode,
    strategy: mode === 'existing' ? 'full_rebalance' : strategy,
    currentTotalTwd,
    contributionTwd: rawContribution,
    projectedTotalTwd,
    totalBuyTwd,
    totalSellTwd,
    thresholdBps,
    hasAlert: baseSummary.hasAlert,
    projectedHasAlert: buckets.some((b) => b.projectedIsOverThreshold),
    buckets,
  };
}
