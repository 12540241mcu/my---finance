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
import { normalizeSymbolKey } from '@/lib/symbol';
import type { CurrencyCode, FxRateDoc, MarketPriceDoc } from '@/types/finance';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function mapFxRateDoc(snap: QueryDocumentSnapshot<DocumentData>): FxRateDoc {
  const data = snap.data();
  const rawDate = String(data.rateDate ?? '').trim();
  return {
    pair: String(data.pair ?? snap.id),
    baseCurrency: (data.baseCurrency as CurrencyCode) ?? 'USD',
    quoteCurrency: 'TWD',
    rate: Number(data.rate ?? 0),
    rateDate: ISO_DATE_RE.test(rawDate) ? rawDate : '',
    source: String(data.source ?? ''),
    updatedAt: timestampToEpochMs(data.updatedAt ?? data.fetchedAt, 0),
  };
}

function mapMarketPriceDoc(
  snap: QueryDocumentSnapshot<DocumentData>,
): MarketPriceDoc {
  const data = snap.data();
  const rawClose = data.close ?? data.closePrice;
  const closeNum = Number(rawClose ?? 0);
  const rawDate = String(data.priceDate ?? '').trim();
  const rawMarket = String(data.market ?? 'TWSE').toUpperCase();
  const market: MarketPriceDoc['market'] =
    rawMarket === 'TPEX' ? 'TPEX' : rawMarket === 'US' ? 'US' : 'TWSE';

  return {
    symbol: normalizeSymbolKey(String(data.symbol ?? snap.id)),
    name: data.name ? String(data.name) : undefined,
    market,
    currency: (data.currency as CurrencyCode) ?? 'TWD',
    closePrice: Number.isFinite(closeNum) && closeNum > 0 ? closeNum : 0,
    priceDate: ISO_DATE_RE.test(rawDate) ? rawDate : '',
    source: String(data.source ?? ''),
    updatedAt: timestampToEpochMs(data.fetchedAt ?? data.updatedAt, 0),
  };
}

export async function listFxRates(): Promise<Record<string, FxRateDoc>> {
  const db = getFirebaseDb();
  const snap = await getDocs(collection(db, firestorePaths.fxRates()));
  const result: Record<string, FxRateDoc> = {};
  for (const docSnap of snap.docs) {
    const item = mapFxRateDoc(docSnap);
    if (Number.isFinite(item.rate) && item.rate > 0) {
      result[item.pair] = item;
    }
  }
  return result;
}

/**
 * 讀取 Firestore `marketPrices` 集合並以正規化代號（如 `0052`）與原始文件 ID 建立索引，
 * 若同時存在新舊文件（如 `0052` 與 `0052.TW`），優先採用 `priceDate` 較新者。
 */
export async function listMarketPrices(): Promise<
  Record<string, MarketPriceDoc>
> {
  const db = getFirebaseDb();
  const snap = await getDocs(collection(db, firestorePaths.marketPrices()));
  const result: Record<string, MarketPriceDoc> = {};

  for (const docSnap of snap.docs) {
    const item = mapMarketPriceDoc(docSnap);
    if (item.closePrice <= 0 || !item.symbol) continue;

    const normalizedKey = normalizeSymbolKey(item.symbol);
    const existing = result[normalizedKey];
    if (!existing || item.priceDate >= existing.priceDate) {
      result[normalizedKey] = item;
    }

    // 同步保留原始文件 ID 索引，確保精確比對與舊資料相容
    const rawIdKey = docSnap.id.trim().toUpperCase();
    if (rawIdKey && rawIdKey !== normalizedKey) {
      const existingRaw = result[rawIdKey];
      if (!existingRaw || item.priceDate >= existingRaw.priceDate) {
        result[rawIdKey] = item;
      }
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
