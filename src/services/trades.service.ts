import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { useAuth } from '@/features/auth/AuthContext';
import { getFirebaseDb } from '@/lib/firebase';
import { extractDocMeta, firestorePaths } from '@/lib/firestore-paths';
import type {
  CurrencyCode,
  IsoDateString,
  MinorUnit,
  Trade,
  TradeType,
} from '@/types/finance';

function mapTradeDoc(snap: QueryDocumentSnapshot<DocumentData>): Trade {
  const data = snap.data();
  const meta = extractDocMeta(snap);
  const base = {
    ...meta,
    accountId: String(data.accountId),
    symbol: String(data.symbol),
    symbolName: (data.symbolName as string | null | undefined) ?? null,
    tradeDate: String(data.tradeDate),
    currency: (data.currency as CurrencyCode) ?? 'TWD',
    feeMinor: Number(data.feeMinor ?? 0),
    taxMinor: Number(data.taxMinor ?? 0),
    netCashflowMinor: Number(data.netCashflowMinor ?? 0),
    note: (data.note as string | null | undefined) ?? null,
  };

  switch (data.type as TradeType) {
    case 'buy':
      return {
        ...base,
        type: 'buy',
        quantity: Number(data.quantity),
        unitPrice: Number(data.unitPrice),
        grossAmountMinor: Number(data.grossAmountMinor),
      };
    case 'sell':
      return {
        ...base,
        type: 'sell',
        quantity: Number(data.quantity),
        unitPrice: Number(data.unitPrice),
        grossAmountMinor: Number(data.grossAmountMinor),
      };
    case 'cashDividend':
      return {
        ...base,
        type: 'cashDividend',
        grossAmountMinor: Number(data.grossAmountMinor),
      };
    case 'stockDividend':
      return {
        ...base,
        type: 'stockDividend',
        quantity: Number(data.quantity),
      };
    default:
      return {
        ...base,
        type: 'split',
        splitRatio: Number(data.splitRatio),
      };
  }
}

export type TradeWriteInput =
  | {
      type: 'buy' | 'sell';
      accountId: string;
      symbol: string;
      symbolName?: string | null;
      tradeDate: IsoDateString;
      currency: CurrencyCode;
      quantity: number;
      unitPrice: number;
      grossAmountMinor: MinorUnit;
      feeMinor: MinorUnit;
      taxMinor: MinorUnit;
      note?: string | null;
    }
  | {
      type: 'cashDividend';
      accountId: string;
      symbol: string;
      symbolName?: string | null;
      tradeDate: IsoDateString;
      currency: CurrencyCode;
      grossAmountMinor: MinorUnit;
      feeMinor: MinorUnit;
      taxMinor: MinorUnit;
      note?: string | null;
    }
  | {
      type: 'stockDividend';
      accountId: string;
      symbol: string;
      symbolName?: string | null;
      tradeDate: IsoDateString;
      currency: CurrencyCode;
      quantity: number;
      feeMinor: MinorUnit;
      taxMinor: MinorUnit;
      note?: string | null;
    }
  | {
      type: 'split';
      accountId: string;
      symbol: string;
      symbolName?: string | null;
      tradeDate: IsoDateString;
      currency: CurrencyCode;
      splitRatio: number;
      feeMinor: MinorUnit;
      taxMinor: MinorUnit;
      note?: string | null;
    };

/** 依投資人視角計算標準淨現金流（投入為負、領回／配息為正） */
export function computeTradeNetCashflowMinor(input: TradeWriteInput): MinorUnit {
  const fee = Math.max(0, Math.round(input.feeMinor));
  const tax = Math.max(0, Math.round(input.taxMinor));

  switch (input.type) {
    case 'buy':
      return -(Math.round(input.grossAmountMinor) + fee + tax);
    case 'sell':
    case 'cashDividend':
      return Math.round(input.grossAmountMinor) - fee - tax;
    case 'stockDividend':
    case 'split':
      return -(fee + tax);
  }
}

function buildTradePayload(input: TradeWriteInput) {
  const feeMinor = Math.max(0, Math.round(input.feeMinor));
  const taxMinor = Math.max(0, Math.round(input.taxMinor));
  const netCashflowMinor = computeTradeNetCashflowMinor(input);

  const base = {
    type: input.type,
    accountId: input.accountId,
    symbol: input.symbol.trim().toUpperCase(),
    symbolName: input.symbolName?.trim() || null,
    tradeDate: input.tradeDate,
    currency: input.currency,
    feeMinor,
    taxMinor,
    netCashflowMinor,
    note: input.note?.trim() || null,
  };

  switch (input.type) {
    case 'buy':
    case 'sell':
      return {
        ...base,
        quantity: input.quantity,
        unitPrice: input.unitPrice,
        grossAmountMinor: Math.round(input.grossAmountMinor),
      };
    case 'cashDividend':
      return {
        ...base,
        grossAmountMinor: Math.round(input.grossAmountMinor),
      };
    case 'stockDividend':
      return {
        ...base,
        quantity: input.quantity,
      };
    case 'split':
      return {
        ...base,
        splitRatio: input.splitRatio,
      };
  }
}

export async function listTrades(uid: string): Promise<Trade[]> {
  const db = getFirebaseDb();
  // 僅以單欄位索引查詢並於前端次序補齊 createdAt，避免複合索引建置延遲且零額外讀取成本
  const q = query(
    collection(db, firestorePaths.trades(uid)),
    orderBy('tradeDate', 'desc'),
  );
  const snap = await getDocs(q);
  return snap.docs
    .map(mapTradeDoc)
    .sort((a, b) => b.tradeDate.localeCompare(a.tradeDate) || b.createdAt - a.createdAt);
}

export async function createTrade(uid: string, input: TradeWriteInput): Promise<string> {
  const db = getFirebaseDb();
  const ref = doc(collection(db, firestorePaths.trades(uid)));
  await setDoc(ref, {
    ...buildTradePayload(input),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateTrade(
  uid: string,
  tradeId: string,
  input: TradeWriteInput,
): Promise<void> {
  const db = getFirebaseDb();
  await updateDoc(doc(db, firestorePaths.tradeDoc(uid, tradeId)), {
    ...buildTradePayload(input),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteTrade(uid: string, tradeId: string): Promise<void> {
  const db = getFirebaseDb();
  await deleteDoc(doc(db, firestorePaths.tradeDoc(uid, tradeId)));
}

export function useTrades() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['trades', user?.uid],
    queryFn: () => listTrades(user!.uid),
    enabled: Boolean(user),
  });
}

export function useCreateTrade() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: TradeWriteInput) => createTrade(user!.uid, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['trades', user?.uid] });
    },
  });
}

export function useUpdateTrade() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ tradeId, input }: { tradeId: string; input: TradeWriteInput }) =>
      updateTrade(user!.uid, tradeId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['trades', user?.uid] });
    },
  });
}

export function useDeleteTrade() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (tradeId: string) => deleteTrade(user!.uid, tradeId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['trades', user?.uid] });
    },
  });
}
