import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { useAuth } from '@/features/auth/AuthContext';
import { toMonthKey } from '@/lib/date';
import { getFirebaseDb } from '@/lib/firebase';
import { extractDocMeta, firestorePaths } from '@/lib/firestore-paths';
import type {
  CurrencyCode,
  IsoDateString,
  MinorUnit,
  MonthKey,
  Transaction,
  TransactionType,
} from '@/types/finance';

export function mapTransactionDoc(snap: QueryDocumentSnapshot<DocumentData>): Transaction {
  const data = snap.data();
  const meta = extractDocMeta(snap);
  const base = {
    ...meta,
    currency: data.currency as CurrencyCode,
    accountId: String(data.accountId),
    date: String(data.date),
    monthKey: String(data.monthKey),
    note: (data.note as string | null | undefined) ?? null,
    tags: Array.isArray(data.tags) ? (data.tags as string[]) : undefined,
  };

  switch (data.type as TransactionType) {
    case 'expense':
      return {
        ...base,
        type: 'expense',
        amountMinor: Number(data.amountMinor),
        categoryId: String(data.categoryId),
      };
    case 'income':
      return {
        ...base,
        type: 'income',
        amountMinor: Number(data.amountMinor),
        categoryId: String(data.categoryId),
      };
    case 'transfer':
      return {
        ...base,
        type: 'transfer',
        amountMinor: Number(data.amountMinor),
        toAccountId: String(data.toAccountId),
        toAmountMinor: data.toAmountMinor != null ? Number(data.toAmountMinor) : null,
        feeMinor: data.feeMinor != null ? Number(data.feeMinor) : null,
      };
    default:
      return {
        ...base,
        type: 'adjust',
        amountMinor: Number(data.amountMinor),
      };
  }
}

export type TransactionWriteInput =
  | {
      type: 'expense' | 'income';
      amountMinor: MinorUnit;
      currency: CurrencyCode;
      accountId: string;
      categoryId: string;
      date: IsoDateString;
      note?: string | null;
      tags?: string[];
    }
  | {
      type: 'transfer';
      amountMinor: MinorUnit;
      currency: CurrencyCode;
      accountId: string;
      toAccountId: string;
      toAmountMinor?: MinorUnit | null;
      feeMinor?: MinorUnit | null;
      date: IsoDateString;
      note?: string | null;
      tags?: string[];
    }
  | {
      type: 'adjust';
      amountMinor: MinorUnit;
      currency: CurrencyCode;
      accountId: string;
      date: IsoDateString;
      note?: string | null;
      tags?: string[];
    };

function buildFirestorePayload(input: TransactionWriteInput) {
  const monthKey = toMonthKey(input.date);
  const cleanTags = (input.tags ?? [])
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 10);

  const common = {
    type: input.type,
    amountMinor: Math.round(input.amountMinor),
    currency: input.currency,
    accountId: input.accountId,
    date: input.date,
    monthKey,
    note: input.note?.trim() || null,
    ...(cleanTags.length > 0 ? { tags: cleanTags } : {}),
  };

  if (input.type === 'expense' || input.type === 'income') {
    return {
      ...common,
      categoryId: input.categoryId,
    };
  }

  if (input.type === 'transfer') {
    return {
      ...common,
      toAccountId: input.toAccountId,
      toAmountMinor:
        input.toAmountMinor != null ? Math.round(input.toAmountMinor) : null,
      feeMinor: input.feeMinor != null ? Math.round(input.feeMinor) : null,
    };
  }

  return common;
}

/**
 * 離線安全提交：
 * - 在線時正常等待 Firestore 寫入完成。
 * - 斷網時，Firestore persistentLocalCache 會在呼叫當下立即寫入本機 IndexedDB 佇列；
 *   若不設離線放行，await 會一直等到恢復連線才 resolve。
 *   透過預先產生文件 ID + 短暫等待本機排隊，可讓離線記帳立即完成且恢復連線後絕不重複寫入。
 */
async function commitOfflineSafe(writePromise: Promise<void>): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    await Promise.race([
      writePromise,
      new Promise<void>((resolve) => setTimeout(resolve, 150)),
    ]);
    return;
  }
  await writePromise;
}

export async function listTransactionsByMonth(
  uid: string,
  monthKey: MonthKey,
): Promise<Transaction[]> {
  const db = getFirebaseDb();
  // 僅以單欄位 monthKey 過濾並於前端依 date / createdAt 降冪排序（讀取筆數完全相同，且免等待複合索引）
  const q = query(
    collection(db, firestorePaths.transactions(uid)),
    where('monthKey', '==', monthKey),
  );
  const snap = await getDocs(q);
  return snap.docs
    .map(mapTransactionDoc)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
}

export async function createTransaction(
  uid: string,
  input: TransactionWriteInput,
): Promise<Transaction> {
  const db = getFirebaseDb();
  // 預先產生唯一文件 ID，確保離線重試同步時具冪等性（絕不重複寫入）
  const txRef = doc(collection(db, firestorePaths.transactions(uid)));
  const payload = buildFirestorePayload(input);
  const now = Date.now();

  await commitOfflineSafe(
    setDoc(txRef, {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
  );

  const monthKey = toMonthKey(input.date);
  const base = {
    id: txRef.id,
    currency: input.currency,
    accountId: input.accountId,
    date: input.date,
    monthKey,
    note: input.note?.trim() || null,
    tags: input.tags?.filter(Boolean),
    createdAt: now,
    updatedAt: now,
  };

  if (input.type === 'expense' || input.type === 'income') {
    return {
      ...base,
      type: input.type,
      amountMinor: Math.round(input.amountMinor),
      categoryId: input.categoryId,
    };
  }
  if (input.type === 'transfer') {
    return {
      ...base,
      type: 'transfer',
      amountMinor: Math.round(input.amountMinor),
      toAccountId: input.toAccountId,
      toAmountMinor: input.toAmountMinor != null ? Math.round(input.toAmountMinor) : null,
      feeMinor: input.feeMinor != null ? Math.round(input.feeMinor) : null,
    };
  }
  return {
    ...base,
    type: 'adjust',
    amountMinor: Math.round(input.amountMinor),
  };
}

export async function updateTransaction(
  uid: string,
  txId: string,
  input: TransactionWriteInput,
): Promise<void> {
  const db = getFirebaseDb();
  const txRef = doc(db, firestorePaths.transactionDoc(uid, txId));
  const payload = buildFirestorePayload(input);

  await commitOfflineSafe(
    updateDoc(txRef, {
      ...payload,
      updatedAt: serverTimestamp(),
    }),
  );
}

export async function deleteTransaction(uid: string, txId: string): Promise<void> {
  const db = getFirebaseDb();
  const txRef = doc(db, firestorePaths.transactionDoc(uid, txId));
  await commitOfflineSafe(deleteDoc(txRef));
}

export function useMonthTransactions(monthKey: MonthKey) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['transactions', user?.uid, 'month', monthKey],
    queryFn: () => listTransactionsByMonth(user!.uid, monthKey),
    enabled: Boolean(user),
  });
}

export function useCreateTransaction() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: TransactionWriteInput) => createTransaction(user!.uid, input),
    onSuccess: (created) => {
      // 樂觀更新該月快取與全部交易快取，離線也能立刻看到新紀錄與更新後餘額
      queryClient.setQueryData<Transaction[]>(
        ['transactions', user?.uid, 'month', created.monthKey],
        (prev) => (prev ? [created, ...prev.filter((t) => t.id !== created.id)] : [created]),
      );
      queryClient.setQueryData<Transaction[]>(
        ['transactions', user?.uid, 'all'],
        (prev) => (prev ? [created, ...prev.filter((t) => t.id !== created.id)] : [created]),
      );

      if (typeof navigator === 'undefined' || navigator.onLine) {
        void queryClient.invalidateQueries({ queryKey: ['transactions', user?.uid] });
      }
    },
  });
}

export function useUpdateTransaction() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ txId, input }: { txId: string; input: TransactionWriteInput }) =>
      updateTransaction(user!.uid, txId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['transactions', user?.uid] });
    },
  });
}

export function useDeleteTransaction() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (txId: string) => deleteTransaction(user!.uid, txId),
    onSuccess: (_data, txId) => {
      queryClient.setQueriesData<Transaction[]>(
        { queryKey: ['transactions', user?.uid] },
        (prev) => (prev ? prev.filter((t) => t.id !== txId) : prev),
      );
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void queryClient.invalidateQueries({ queryKey: ['transactions', user?.uid] });
      }
    },
  });
}
