import {
  Timestamp,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import type { BudgetKey, EpochMs, SnapshotDateKey } from '@/types/finance';

/** 集中管理所有 Firestore Collection / Document 路徑 */
export const firestorePaths = {
  userDoc: (uid: string) => `users/${uid}`,
  accounts: (uid: string) => `users/${uid}/accounts`,
  accountDoc: (uid: string, accountId: string) => `users/${uid}/accounts/${accountId}`,
  categories: (uid: string) => `users/${uid}/categories`,
  categoryDoc: (uid: string, categoryId: string) => `users/${uid}/categories/${categoryId}`,
  transactions: (uid: string) => `users/${uid}/transactions`,
  transactionDoc: (uid: string, txId: string) => `users/${uid}/transactions/${txId}`,
  trades: (uid: string) => `users/${uid}/trades`,
  tradeDoc: (uid: string, tradeId: string) => `users/${uid}/trades/${tradeId}`,
  assets: (uid: string) => `users/${uid}/assets`,
  assetDoc: (uid: string, assetId: string) => `users/${uid}/assets/${assetId}`,
  allocationTargetDefault: (uid: string) => `users/${uid}/allocationTargets/default`,
  snapshots: (uid: string) => `users/${uid}/snapshots`,
  snapshotDoc: (uid: string, dateKey: SnapshotDateKey) => `users/${uid}/snapshots/${dateKey}`,
  budgets: (uid: string) => `users/${uid}/budgets`,
  budgetDoc: (uid: string, budgetKey: BudgetKey) => `users/${uid}/budgets/${budgetKey}`,
  budgetDefault: (uid: string) => `users/${uid}/budgets/default`,
  recurringRules: (uid: string) => `users/${uid}/recurringRules`,
  recurringRuleDoc: (uid: string, ruleId: string) => `users/${uid}/recurringRules/${ruleId}`,
  marketPrices: () => 'marketPrices',
  marketPriceDoc: (symbol: string) => `marketPrices/${symbol}`,
  fxRates: () => 'fxRates',
  fxRateDoc: (pair: string) => `fxRates/${pair}`,
} as const;

/**
 * 將 Firestore Timestamp（含離線 pending serverTimestamp 為 null 的狀況）轉為 EpochMs。
 */
export function timestampToEpochMs(value: unknown, fallbackMs: EpochMs = Date.now()): EpochMs {
  if (value instanceof Timestamp) {
    return value.toMillis();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (
    value !== null &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as { toMillis: unknown }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  return fallbackMs;
}

/** 輔助解析文件的基本 id + createdAt/updatedAt 欄位 */
export function extractDocMeta(snapshot: QueryDocumentSnapshot<DocumentData>) {
  const data = snapshot.data();
  const now = Date.now();
  return {
    id: snapshot.id,
    createdAt: timestampToEpochMs(data.createdAt, now),
    updatedAt: timestampToEpochMs(data.updatedAt, now),
  };
}
