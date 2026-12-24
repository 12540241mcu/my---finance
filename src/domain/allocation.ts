import type {
  AllocationBucketSummary,
  AllocationTargetDoc,
  AllocationTargetItem,
  AssetClass,
  BasisPoints,
  MinorUnit,
  RebalanceSummary,
} from '@/types/finance';

export const TARGET_TOTAL_BPS: BasisPoints = 10000;
export const DEFAULT_REBALANCE_THRESHOLD_BPS: BasisPoints = 500; // 5 個百分點

export interface AllocationValidationResult {
  valid: boolean;
  totalBps: BasisPoints;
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
    return { valid: false, totalBps: 0, error: '請至少設定一項資產配置類別' };
  }

  const seen = new Set<AssetClass>();
  let totalBps = 0;

  for (const item of items) {
    if (seen.has(item.assetClass)) {
      return {
        valid: false,
        totalBps,
        error: `資產類別「${item.label || item.assetClass}」重複設定`,
      };
    }
    seen.add(item.assetClass);

    if (!Number.isSafeInteger(item.targetBps) || item.targetBps < 0) {
      return {
        valid: false,
        totalBps,
        error: `資產類別「${item.label || item.assetClass}」目標比例必須為非負整數基點`,
      };
    }
    totalBps += item.targetBps;
  }

  if (totalBps !== TARGET_TOTAL_BPS) {
    const diffPct = ((TARGET_TOTAL_BPS - totalBps) / 100).toFixed(2);
    return {
      valid: false,
      totalBps,
      error: `目標配置總和必須為 100%（目前為 ${(totalBps / 100).toFixed(2)}%，差額 ${diffPct}%）`,
    };
  }

  return { valid: true, totalBps };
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
  const buckets: AllocationBucketSummary[] = [];

  for (const item of targetDoc.items) {
    const actualValueTwd = Math.max(0, actualByClassTwd[item.assetClass] ?? 0);
    const actualBps =
      totalAllocatedAssetsTwd > 0
        ? Math.round((actualValueTwd / totalAllocatedAssetsTwd) * TARGET_TOTAL_BPS)
        : 0;
    const driftBps = actualBps - item.targetBps;
    const targetValueTwd = Math.round((totalAllocatedAssetsTwd * item.targetBps) / TARGET_TOTAL_BPS);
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
      label: assetClass,
      actualValueTwd,
      actualBps,
      targetBps: 0,
      driftBps,
      rebalanceDeltaTwd: -actualValueTwd,
      isOverThreshold: totalAllocatedAssetsTwd > 0 && Math.abs(driftBps) > thresholdBps,
    });
  }

  return {
    totalAllocatedAssetsTwd,
    thresholdBps,
    hasAlert: buckets.some((b) => b.isOverThreshold),
    buckets,
  };
}
