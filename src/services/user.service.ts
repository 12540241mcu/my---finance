import {
  collection,
  doc,
  getDoc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { getFirebaseDb } from '@/lib/firebase';
import { firestorePaths, timestampToEpochMs } from '@/lib/firestore-paths';
import type {
  AccountType,
  AssetClass,
  AssetHorizon,
  CategoryKind,
  UserProfile,
  UserSettings,
} from '@/types/finance';

export const DEFAULT_USER_SETTINGS: UserSettings = {
  theme: 'system',
  stockColorScheme: 'tw',
  rebalanceThresholdBps: 500,
  lastUsedAccountId: null,
};

interface SeedCategory {
  name: string;
  kind: CategoryKind;
  color: string;
}

const DEFAULT_CATEGORIES: SeedCategory[] = [
  { name: '飲食', kind: 'expense', color: '#f97316' },
  { name: '交通', kind: 'expense', color: '#3b82f6' },
  { name: '日用', kind: 'expense', color: '#14b8a6' },
  { name: '娛樂', kind: 'expense', color: '#a855f7' },
  { name: '居住', kind: 'expense', color: '#6366f1' },
  { name: '醫療', kind: 'expense', color: '#ef4444' },
  { name: '學習', kind: 'expense', color: '#0ea5e9' },
  { name: '其他支出', kind: 'expense', color: '#64748b' },
  { name: '薪資', kind: 'income', color: '#16a34a' },
  { name: '獎金', kind: 'income', color: '#eab308' },
  { name: '股利利息', kind: 'income', color: '#dc2626' },
  { name: '兼職副業', kind: 'income', color: '#06b6d4' },
  { name: '其他收入', kind: 'income', color: '#64748b' },
];

interface SeedAccount {
  name: string;
  institution: string | null;
  type: AccountType;
  horizon: AssetHorizon;
  assetClass: AssetClass;
}

const DEFAULT_ACCOUNTS: SeedAccount[] = [
  {
    name: '現金錢包',
    institution: null,
    type: 'cash',
    horizon: 'short',
    assetClass: 'cash',
  },
  {
    name: '主要活存帳戶',
    institution: '銀行',
    type: 'checking',
    horizon: 'short',
    assetClass: 'cash',
  },
];

/**
 * 讀取使用者設定；若為首次登入則以 Batch 原子建立：
 * - users/{uid} 個人設定
 * - 2 個預設帳戶（現金錢包、主要活存帳戶）
 * - 13 個預設收支分類
 */
export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const db = getFirebaseDb();
  const userRef = doc(db, firestorePaths.userDoc(user.uid));
  const snap = await getDoc(userRef);

  if (snap.exists()) {
    const data = snap.data();
    const now = Date.now();
    return {
      uid: user.uid,
      displayName: String(data.displayName ?? user.displayName ?? 'WealthNote 使用者'),
      email: (data.email as string | null | undefined) ?? user.email ?? null,
      baseCurrency: 'TWD',
      settings: {
        ...DEFAULT_USER_SETTINGS,
        ...(data.settings as Partial<UserSettings> | undefined),
      },
      createdAt: timestampToEpochMs(data.createdAt, now),
      updatedAt: timestampToEpochMs(data.updatedAt, now),
    };
  }

  const batch = writeBatch(db);
  const accountsCol = collection(db, firestorePaths.accounts(user.uid));
  const categoriesCol = collection(db, firestorePaths.categories(user.uid));

  let firstAccountId: string | null = null;
  DEFAULT_ACCOUNTS.forEach((acc, index) => {
    const accRef = doc(accountsCol);
    if (index === 0) firstAccountId = accRef.id;
    batch.set(accRef, {
      name: acc.name,
      institution: acc.institution,
      type: acc.type,
      currency: 'TWD',
      initialBalanceMinor: 0,
      includeInNetWorth: true,
      horizon: acc.horizon,
      assetClass: acc.assetClass,
      sortOrder: index,
      isArchived: false,
      note: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  DEFAULT_CATEGORIES.forEach((cat, index) => {
    const catRef = doc(categoriesCol);
    batch.set(catRef, {
      name: cat.name,
      kind: cat.kind,
      icon: null,
      color: cat.color,
      sortOrder: index,
      isArchived: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  const displayName = (user.displayName?.trim() || 'WealthNote 使用者').slice(0, 80);
  const settings: UserSettings = {
    ...DEFAULT_USER_SETTINGS,
    lastUsedAccountId: firstAccountId,
  };

  batch.set(userRef, {
    displayName,
    email: user.email ?? null,
    baseCurrency: 'TWD',
    settings,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await batch.commit();

  const now = Date.now();
  return {
    uid: user.uid,
    displayName,
    email: user.email ?? null,
    baseCurrency: 'TWD',
    settings,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateUserSettings(
  uid: string,
  nextSettings: UserSettings,
): Promise<void> {
  const db = getFirebaseDb();
  const userRef = doc(db, firestorePaths.userDoc(uid));
  await updateDoc(userRef, {
    settings: nextSettings,
    updatedAt: serverTimestamp(),
  });
}
