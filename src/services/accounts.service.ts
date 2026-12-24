import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { useAuth } from '@/features/auth/AuthContext';
import { getTodayIsoDate, toMonthKey } from '@/lib/date';
import { getFirebaseDb } from '@/lib/firebase';
import { extractDocMeta, firestorePaths } from '@/lib/firestore-paths';
import type {
  Account,
  AccountType,
  AssetClass,
  AssetHorizon,
  CurrencyCode,
  IsoDateString,
  MinorUnit,
  Transaction,
} from '@/types/finance';

function mapAccountDoc(snap: QueryDocumentSnapshot<DocumentData>): Account {
  const data = snap.data();
  const meta = extractDocMeta(snap);
  return {
    ...meta,
    name: String(data.name),
    institution: (data.institution as string | null | undefined) ?? null,
    type: data.type as AccountType,
    currency: data.currency as CurrencyCode,
    initialBalanceMinor: Number(data.initialBalanceMinor ?? 0),
    includeInNetWorth: Boolean(data.includeInNetWorth ?? true),
    horizon: (data.horizon as AssetHorizon) ?? 'short',
    assetClass: (data.assetClass as AssetClass) ?? 'cash',
    sortOrder: Number(data.sortOrder ?? 0),
    isArchived: Boolean(data.isArchived ?? false),
    note: (data.note as string | null | undefined) ?? null,
  };
}

function mapTransactionDoc(snap: QueryDocumentSnapshot<DocumentData>): Transaction {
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

  switch (data.type) {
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
        toAmountMinor:
          data.toAmountMinor != null ? Number(data.toAmountMinor) : null,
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

export interface AccountFormInput {
  name: string;
  institution?: string | null;
  type: AccountType;
  currency: CurrencyCode;
  initialBalanceMinor: MinorUnit;
  includeInNetWorth: boolean;
  horizon: AssetHorizon;
  assetClass: AssetClass;
  note?: string | null;
}

export async function listAccounts(uid: string): Promise<Account[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, firestorePaths.accounts(uid)),
    orderBy('sortOrder', 'asc'),
  );
  const snap = await getDocs(q);
  return snap.docs.map(mapAccountDoc);
}

export async function listAllTransactions(uid: string): Promise<Transaction[]> {
  const db = getFirebaseDb();
  const snap = await getDocs(collection(db, firestorePaths.transactions(uid)));
  return snap.docs.map(mapTransactionDoc);
}

export async function createAccount(
  uid: string,
  input: AccountFormInput,
  sortOrder: number,
): Promise<string> {
  const db = getFirebaseDb();
  const ref = await addDoc(collection(db, firestorePaths.accounts(uid)), {
    name: input.name.trim(),
    institution: input.institution?.trim() || null,
    type: input.type,
    currency: input.currency,
    initialBalanceMinor: Math.round(input.initialBalanceMinor),
    includeInNetWorth: input.includeInNetWorth,
    horizon: input.horizon,
    assetClass: input.assetClass,
    sortOrder,
    isArchived: false,
    note: input.note?.trim() || null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateAccount(
  uid: string,
  accountId: string,
  input: AccountFormInput,
): Promise<void> {
  const db = getFirebaseDb();
  await updateDoc(doc(db, firestorePaths.accountDoc(uid, accountId)), {
    name: input.name.trim(),
    institution: input.institution?.trim() || null,
    type: input.type,
    currency: input.currency,
    initialBalanceMinor: Math.round(input.initialBalanceMinor),
    includeInNetWorth: input.includeInNetWorth,
    horizon: input.horizon,
    assetClass: input.assetClass,
    note: input.note?.trim() || null,
    updatedAt: serverTimestamp(),
  });
}

export async function setAccountArchived(
  uid: string,
  accountId: string,
  isArchived: boolean,
): Promise<void> {
  const db = getFirebaseDb();
  await updateDoc(doc(db, firestorePaths.accountDoc(uid, accountId)), {
    isArchived,
    updatedAt: serverTimestamp(),
  });
}

export interface AdjustBalanceInput {
  account: Account;
  currentBalanceMinor: MinorUnit;
  targetBalanceMinor: MinorUnit;
  date?: IsoDateString;
  note?: string;
}

/**
 * F3 餘額調整：寫入一筆 type = 'adjust' 的交易紀錄修正差額，完整保留對帳軌跡。
 */
export async function createBalanceAdjustment(
  uid: string,
  input: AdjustBalanceInput,
): Promise<string> {
  const deltaMinor = Math.round(input.targetBalanceMinor - input.currentBalanceMinor);
  if (deltaMinor === 0) {
    throw new Error('目標餘額與目前計算餘額相同，無需調整');
  }

  const date = input.date || getTodayIsoDate();
  const db = getFirebaseDb();
  const ref = await addDoc(collection(db, firestorePaths.transactions(uid)), {
    type: 'adjust',
    amountMinor: deltaMinor,
    currency: input.account.currency,
    accountId: input.account.id,
    date,
    monthKey: toMonthKey(date),
    note: input.note?.trim() || '餘額對帳調整',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export function useAccounts() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['accounts', user?.uid],
    queryFn: () => listAccounts(user!.uid),
    enabled: Boolean(user),
  });
}

export function useAllTransactions() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['transactions', user?.uid, 'all'],
    queryFn: () => listAllTransactions(user!.uid),
    enabled: Boolean(user),
  });
}

export function useCreateAccount() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ input, sortOrder }: { input: AccountFormInput; sortOrder: number }) =>
      createAccount(user!.uid, input, sortOrder),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['accounts', user?.uid] });
    },
  });
}

export function useUpdateAccount() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ accountId, input }: { accountId: string; input: AccountFormInput }) =>
      updateAccount(user!.uid, accountId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['accounts', user?.uid] });
    },
  });
}

export function useSetAccountArchived() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ accountId, isArchived }: { accountId: string; isArchived: boolean }) =>
      setAccountArchived(user!.uid, accountId, isArchived),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['accounts', user?.uid] });
    },
  });
}

export function useAdjustAccountBalance() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AdjustBalanceInput) => createBalanceAdjustment(user!.uid, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['transactions', user?.uid] });
      void queryClient.invalidateQueries({ queryKey: ['accounts', user?.uid] });
    },
  });
}
