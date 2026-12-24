import {
  deleteUser,
  reauthenticateWithPopup,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  Timestamp,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import { minorToMajor } from '@/domain/money';
import { buildCsvContent, downloadTextFile } from '@/lib/csv';
import { getTodayIsoDate } from '@/lib/date';
import { getFirebaseDb, googleAuthProvider } from '@/lib/firebase';
import { firestorePaths } from '@/lib/firestore-paths';
import { listAccounts, listAllTransactions } from '@/services/accounts.service';
import { listCategories } from '@/services/categories.service';
import { listTrades } from '@/services/trades.service';

const USER_SUBCOLLECTIONS = [
  'accounts',
  'categories',
  'transactions',
  'trades',
  'assets',
  'allocationTargets',
  'snapshots',
  'budgets',
  'recurringRules',
] as const;

/** 遞迴將 Firestore Timestamp 轉為 ISO 字串，方便完整 JSON 備份 */
function serializeFirestoreValue(value: unknown): unknown {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (Array.isArray(value)) {
    return value.map(serializeFirestoreValue);
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as DocumentData)) {
      out[k] = serializeFirestoreValue(v);
    }
    return out;
  }
  return value;
}

/**
 * 匯出個人完整資料為 JSON 備份檔（涵蓋所有 7 個子集合與個人設定）。
 */
export async function exportFullBackupJson(uid: string): Promise<void> {
  const db = getFirebaseDb();
  const profileSnap = await getDoc(doc(db, firestorePaths.userDoc(uid)));
  const profile = profileSnap.exists()
    ? serializeFirestoreValue(profileSnap.data())
    : null;

  const collectionsData: Record<string, Array<Record<string, unknown>>> = {};

  for (const sub of USER_SUBCOLLECTIONS) {
    const snap = await getDocs(collection(db, `users/${uid}/${sub}`));
    collectionsData[sub] = snap.docs.map((docSnap) => ({
      id: docSnap.id,
      ...(serializeFirestoreValue(docSnap.data()) as Record<string, unknown>),
    }));
  }

  const backup = {
    app: 'WealthNote',
    schemaVersion: '1.0',
    exportedAt: new Date().toISOString(),
    uid,
    data: {
      profile,
      ...collectionsData,
    },
  };

  const today = getTodayIsoDate();
  downloadTextFile(
    JSON.stringify(backup, null, 2),
    `wealthnote-backup-${today}.json`,
    'application/json;charset=utf-8',
  );
}

/**
 * 匯出所有記帳交易為 Excel 相容的 UTF-8 BOM CSV。
 */
export async function exportTransactionsCsv(uid: string): Promise<number> {
  const [transactions, accounts, categories] = await Promise.all([
    listAllTransactions(uid),
    listAccounts(uid),
    listCategories(uid),
  ]);

  const accMap = new Map(accounts.map((a) => [a.id, a.name]));
  const catMap = new Map(categories.map((c) => [c.id, c.name]));

  const sorted = [...transactions].sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt,
  );

  const headers = [
    '日期',
    '類型',
    '金額',
    '幣別',
    '類別',
    '帳戶',
    '轉入帳戶',
    '手續費',
    '備註',
    '標籤',
    '交易ID',
  ];

  const rows = sorted.map((tx) => {
    const categoryName =
      tx.type === 'expense' || tx.type === 'income'
        ? (catMap.get(tx.categoryId) ?? tx.categoryId)
        : '';
    const toAccountName =
      tx.type === 'transfer' ? (accMap.get(tx.toAccountId) ?? tx.toAccountId) : '';
    const fee =
      tx.type === 'transfer' && tx.feeMinor != null
        ? minorToMajor(tx.feeMinor, tx.currency)
        : '';

    return [
      tx.date,
      tx.type,
      minorToMajor(tx.amountMinor, tx.currency),
      tx.currency,
      categoryName,
      accMap.get(tx.accountId) ?? tx.accountId,
      toAccountName,
      fee,
      tx.note ?? '',
      (tx.tags ?? []).join(' '),
      tx.id,
    ];
  });

  const csv = buildCsvContent(headers, rows);
  downloadTextFile(
    csv,
    `wealthnote-transactions-${getTodayIsoDate()}.csv`,
    'text/csv;charset=utf-8',
  );
  return sorted.length;
}

/**
 * 匯出所有投資交易紀錄為 Excel 相容的 UTF-8 BOM CSV。
 */
export async function exportTradesCsv(uid: string): Promise<number> {
  const [trades, accounts] = await Promise.all([listTrades(uid), listAccounts(uid)]);
  const accMap = new Map(accounts.map((a) => [a.id, a.name]));

  const headers = [
    '交易日期',
    '類型',
    '證券代號',
    '證券名稱',
    '帳戶',
    '幣別',
    '股數',
    '單價',
    '成交價金/股利',
    '手續費',
    '稅費',
    '淨現金流',
    '分割比例',
    '備註',
    '紀錄ID',
  ];

  const rows = trades.map((t) => [
    t.tradeDate,
    t.type,
    t.symbol,
    t.symbolName ?? '',
    accMap.get(t.accountId) ?? t.accountId,
    t.currency,
    t.type === 'buy' || t.type === 'sell' || t.type === 'stockDividend'
      ? t.quantity
      : '',
    t.type === 'buy' || t.type === 'sell' ? t.unitPrice : '',
    t.type === 'buy' || t.type === 'sell' || t.type === 'cashDividend'
      ? minorToMajor(t.grossAmountMinor, t.currency)
      : '',
    minorToMajor(t.feeMinor, t.currency),
    minorToMajor(t.taxMinor, t.currency),
    minorToMajor(t.netCashflowMinor, t.currency),
    t.type === 'split' ? t.splitRatio : '',
    t.note ?? '',
    t.id,
  ]);

  const csv = buildCsvContent(headers, rows);
  downloadTextFile(
    csv,
    `wealthnote-trades-${getTodayIsoDate()}.csv`,
    'text/csv;charset=utf-8',
  );
  return trades.length;
}

async function deleteCollectionInBatches(path: string): Promise<void> {
  const db = getFirebaseDb();
  const snap = await getDocs(collection(db, path));
  const BATCH_LIMIT = 400;

  for (let i = 0; i < snap.docs.length; i += BATCH_LIMIT) {
    const batch = writeBatch(db);
    for (const docSnap of snap.docs.slice(i, i + BATCH_LIMIT)) {
      batch.delete(docSnap.ref);
    }
    await batch.commit();
  }
}

/**
 * 一鍵永久刪除帳號與所有雲端個人資料：
 * 1. 先透過 Google 重新驗證身分，避免刪除資料後因 requires-recent-login 無法刪除帳號
 * 2. 批次清空 users/{uid} 下全部 7 個子集合
 * 3. 刪除 users/{uid} 主檔
 * 4. 刪除 Firebase Auth 使用者帳號
 */
export async function deleteAccountAndAllData(user: User): Promise<void> {
  await reauthenticateWithPopup(user, googleAuthProvider);

  for (const sub of USER_SUBCOLLECTIONS) {
    await deleteCollectionInBatches(`users/${user.uid}/${sub}`);
  }

  const db = getFirebaseDb();
  await deleteDoc(doc(db, firestorePaths.userDoc(user.uid)));
  await deleteUser(user);
}
