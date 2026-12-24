import { useQuery } from '@tanstack/react-query';
import {
  collection,
  getDocs,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { useAuth } from '@/features/auth/AuthContext';
import { getFirebaseDb } from '@/lib/firebase';
import { firestorePaths, timestampToEpochMs } from '@/lib/firestore-paths';
import type { CurrencyCode, FxRateDoc, MarketPriceDoc } from '@/types/finance';

function mapFxRateDoc(snap: QueryDocumentSnapshot<DocumentData>): FxRateDoc {
  const data = snap.data();
  return {
    pair: String(data.pair ?? snap.id),
    baseCurrency: (data.baseCurrency as CurrencyCode) ?? 'USD',
    quoteCurrency: 'TWD',
    rate: Number(data.rate ?? 0),
    rateDate: String(data.rateDate ?? ''),
    source: String(data.source ?? ''),
    updatedAt: timestampToEpochMs(data.updatedAt, 0),
  };
}

function mapMarketPriceDoc(snap: QueryDocumentSnapshot<DocumentData>): MarketPriceDoc {
  const data = snap.data();
  return {
    symbol: String(data.symbol ?? snap.id),
    name: data.name ? String(data.name) : undefined,
    market: (data.market as MarketPriceDoc['market']) ?? 'TWSE',
    currency: (data.currency as CurrencyCode) ?? 'TWD',
    closePrice: Number(data.closePrice ?? 0),
    priceDate: String(data.priceDate ?? ''),
    source: String(data.source ?? ''),
    updatedAt: timestampToEpochMs(data.updatedAt, 0),
  };
}

export async function listFxRates(): Promise<Record<string, FxRateDoc>> {
  const db = getFirebaseDb();
  const snap = await getDocs(collection(db, firestorePaths.fxRates()));
  const result: Record<string, FxRateDoc> = {};
  for (const docSnap of snap.docs) {
    const item = mapFxRateDoc(docSnap);
    if (item.rate > 0) {
      result[item.pair] = item;
    }
  }
  return result;
}

export async function listMarketPrices(): Promise<Record<string, MarketPriceDoc>> {
  const db = getFirebaseDb();
  const snap = await getDocs(collection(db, firestorePaths.marketPrices()));
  const result: Record<string, MarketPriceDoc> = {};
  for (const docSnap of snap.docs) {
    const item = mapMarketPriceDoc(docSnap);
    if (item.closePrice > 0) {
      result[item.symbol] = item;
    }
  }
  return result;
}

export function useFxRates() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['fxRates'],
    queryFn: listFxRates,
    enabled: Boolean(user),
    staleTime: 10 * 60_000,
  });
}

export function useMarketPrices() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['marketPrices'],
    queryFn: listMarketPrices,
    enabled: Boolean(user),
    staleTime: 10 * 60_000,
  });
}
