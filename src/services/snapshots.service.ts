import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { useAuth } from '@/features/auth/AuthContext';
import { daysBetweenIsoDates, getTodayIsoDate, toSnapshotDateKey } from '@/lib/date';
import { getFirebaseDb } from '@/lib/firebase';
import { extractDocMeta, firestorePaths } from '@/lib/firestore-paths';
import type {
  AssetClass,
  IsoDateString,
  MinorUnit,
  NetWorthSnapshot,
} from '@/types/finance';

function mapSnapshotDoc(snap: QueryDocumentSnapshot<DocumentData>): NetWorthSnapshot {
  const data = snap.data();
  const meta = extractDocMeta(snap);
  return {
    dateKey: String(data.dateKey ?? snap.id),
    date: String(data.date),
    netWorthTwd: Number(data.netWorthTwd ?? 0),
    totalAssetsTwd: Number(data.totalAssetsTwd ?? 0),
    totalLiabilitiesTwd: Number(data.totalLiabilitiesTwd ?? 0),
    byAssetClassTwd: (data.byAssetClassTwd as Partial<Record<AssetClass, MinorUnit>>) ?? {},
    fxRateDate: (data.fxRateDate as string | null | undefined) ?? null,
    marketPriceDate: (data.marketPriceDate as string | null | undefined) ?? null,
    createdAt: meta.createdAt,
    updatedAt: meta.updatedAt,
  };
}

export async function listSnapshots(uid: string): Promise<NetWorthSnapshot[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, firestorePaths.snapshots(uid)),
    orderBy('dateKey', 'asc'),
  );
  const snap = await getDocs(q);
  return snap.docs.map(mapSnapshotDoc);
}

export interface DailySnapshotPayload {
  netWorthTwd: MinorUnit;
  totalAssetsTwd: MinorUnit;
  totalLiabilitiesTwd: MinorUnit;
  byAssetClassTwd: Partial<Record<AssetClass, MinorUnit>>;
  fxRateDate?: IsoDateString | null;
  marketPriceDate?: IsoDateString | null;
}

/**
 * F2 每日淨值快照：當日首次開啟自動寫入一筆（若今日已有快照則不重複覆寫）。
 */
export async function ensureTodaySnapshot(
  uid: string,
  payload: DailySnapshotPayload,
  todayIso: IsoDateString = getTodayIsoDate(),
): Promise<boolean> {
  const dateKey = toSnapshotDateKey(todayIso);
  const db = getFirebaseDb();
  const ref = doc(db, firestorePaths.snapshotDoc(uid, dateKey));
  const existing = await getDoc(ref);
  if (existing.exists()) {
    return false;
  }

  const totalAssetsTwd = Math.max(0, Math.round(payload.totalAssetsTwd));
  const totalLiabilitiesTwd = Math.max(0, Math.round(payload.totalLiabilitiesTwd));
  const netWorthTwd = totalAssetsTwd - totalLiabilitiesTwd;

  await setDoc(ref, {
    dateKey,
    date: todayIso,
    netWorthTwd,
    totalAssetsTwd,
    totalLiabilitiesTwd,
    byAssetClassTwd: payload.byAssetClassTwd,
    fxRateDate: payload.fxRateDate ?? null,
    marketPriceDate: payload.marketPriceDate ?? null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return true;
}

export function useSnapshots() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['snapshots', user?.uid],
    queryFn: () => listSnapshots(user!.uid),
    enabled: Boolean(user),
    staleTime: 5 * 60_000,
  });
}

/**
 * 於資料載入完成後，自動確保今日（Asia/Taipei）已建立一筆淨值快照。
 */
export function useAutoDailySnapshot(
  isReady: boolean,
  payload: DailySnapshotPayload,
): void {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const triggeredForDateRef = useRef<string | null>(null);

  useEffect(() => {
    if (!user || !isReady) return;
    const todayIso = getTodayIsoDate();
    const guardKey = `${user.uid}:${todayIso}`;
    if (triggeredForDateRef.current === guardKey) return;
    triggeredForDateRef.current = guardKey;

    void ensureTodaySnapshot(user.uid, payload, todayIso)
      .then((created) => {
        if (created) {
          void queryClient.invalidateQueries({ queryKey: ['snapshots', user.uid] });
        }
      })
      .catch((err) => {
        console.warn('自動寫入每日淨值快照失敗:', err);
      });
  }, [isReady, payload, queryClient, user]);
}

export interface MonthOverMonthDelta {
  deltaTwd: MinorUnit;
  /** 當基準快照淨資產為 0 時回傳 null，避免產生 Infinity / NaN 或誤報 0% */
  deltaRate: number | null;
  referenceDate: IsoDateString;
  baselineNetWorthTwd: MinorUnit;
  /** 基準快照距今天數 */
  daysAgo: number;
  /** 是否為約一個月前（>= 25 天）之快照；false 表示僅有近期／前一日快照 */
  isMonthSpan: boolean;
}

/**
 * 尋找距離 30 天前最近的一筆歷史快照，計算「較上月變化」。
 * 若尚無今日以前的歷史快照，回傳 null（由 UI 顯示清楚提示而非誤報 0% 或 NaN）。
 */
export function calculateNetWorthMomDelta(
  snapshots: readonly NetWorthSnapshot[],
  currentNetWorthTwd: MinorUnit,
  todayIso: IsoDateString = getTodayIsoDate(),
): MonthOverMonthDelta | null {
  if (snapshots.length === 0) return null;

  // 找距離今日最接近 30 天前的非今日快照；若尚無 30 天資料則退而求其次找最早的非今日快照
  const nonToday = snapshots.filter((s) => s.date < todayIso);
  if (nonToday.length === 0) return null;

  let baseline = nonToday[0];
  let bestDistance = Math.abs(daysBetweenIsoDates(baseline.date, todayIso) - 30);

  for (const snap of nonToday) {
    const dist = Math.abs(daysBetweenIsoDates(snap.date, todayIso) - 30);
    if (dist < bestDistance) {
      bestDistance = dist;
      baseline = snap;
    }
  }

  const daysAgo = daysBetweenIsoDates(baseline.date, todayIso);
  const deltaTwd = currentNetWorthTwd - baseline.netWorthTwd;
  const deltaRate =
    baseline.netWorthTwd !== 0 ? deltaTwd / Math.abs(baseline.netWorthTwd) : null;

  return {
    deltaTwd,
    deltaRate,
    referenceDate: baseline.date,
    baselineNetWorthTwd: baseline.netWorthTwd,
    daysAgo,
    isMonthSpan: daysAgo >= 25,
  };
}
