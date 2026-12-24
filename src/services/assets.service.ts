import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  serverTimestamp,
  updateDoc,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { useAuth } from '@/features/auth/AuthContext';
import { getFirebaseDb } from '@/lib/firebase';
import { extractDocMeta, firestorePaths } from '@/lib/firestore-paths';
import type {
  AssetClass,
  AssetHorizon,
  CurrencyCode,
  IsoDateString,
  ManualAsset,
  MinorUnit,
} from '@/types/finance';

function mapManualAssetDoc(snap: QueryDocumentSnapshot<DocumentData>): ManualAsset {
  const data = snap.data();
  const meta = extractDocMeta(snap);
  return {
    ...meta,
    name: String(data.name),
    assetClass: (data.assetClass as AssetClass) ?? 'other',
    currency: (data.currency as CurrencyCode) ?? 'TWD',
    valuationMinor: Number(data.valuationMinor ?? 0),
    valuationDate: String(data.valuationDate),
    includeInNetWorth: Boolean(data.includeInNetWorth ?? true),
    horizon: (data.horizon as AssetHorizon) ?? 'long',
    isArchived: Boolean(data.isArchived ?? false),
    note: (data.note as string | null | undefined) ?? null,
  };
}

export interface ManualAssetFormInput {
  name: string;
  assetClass: AssetClass;
  currency: CurrencyCode;
  valuationMinor: MinorUnit;
  valuationDate: IsoDateString;
  includeInNetWorth: boolean;
  horizon: AssetHorizon;
  note?: string | null;
}

export async function listManualAssets(uid: string): Promise<ManualAsset[]> {
  const db = getFirebaseDb();
  const snap = await getDocs(collection(db, firestorePaths.assets(uid)));
  return snap.docs.map(mapManualAssetDoc);
}

export async function createManualAsset(
  uid: string,
  input: ManualAssetFormInput,
): Promise<string> {
  const db = getFirebaseDb();
  const ref = await addDoc(collection(db, firestorePaths.assets(uid)), {
    name: input.name.trim(),
    assetClass: input.assetClass,
    currency: input.currency,
    valuationMinor: Math.max(0, Math.round(input.valuationMinor)),
    valuationDate: input.valuationDate,
    includeInNetWorth: input.includeInNetWorth,
    horizon: input.horizon,
    isArchived: false,
    note: input.note?.trim() || null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateManualAsset(
  uid: string,
  assetId: string,
  input: ManualAssetFormInput,
): Promise<void> {
  const db = getFirebaseDb();
  await updateDoc(doc(db, firestorePaths.assetDoc(uid, assetId)), {
    name: input.name.trim(),
    assetClass: input.assetClass,
    currency: input.currency,
    valuationMinor: Math.max(0, Math.round(input.valuationMinor)),
    valuationDate: input.valuationDate,
    includeInNetWorth: input.includeInNetWorth,
    horizon: input.horizon,
    note: input.note?.trim() || null,
    updatedAt: serverTimestamp(),
  });
}

export async function setManualAssetArchived(
  uid: string,
  assetId: string,
  isArchived: boolean,
): Promise<void> {
  const db = getFirebaseDb();
  await updateDoc(doc(db, firestorePaths.assetDoc(uid, assetId)), {
    isArchived,
    updatedAt: serverTimestamp(),
  });
}

export function useManualAssets() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['manualAssets', user?.uid],
    queryFn: () => listManualAssets(user!.uid),
    enabled: Boolean(user),
  });
}

export function useCreateManualAsset() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ManualAssetFormInput) => createManualAsset(user!.uid, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['manualAssets', user?.uid] });
    },
  });
}

export function useUpdateManualAsset() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ assetId, input }: { assetId: string; input: ManualAssetFormInput }) =>
      updateManualAsset(user!.uid, assetId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['manualAssets', user?.uid] });
    },
  });
}

export function useSetManualAssetArchived() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ assetId, isArchived }: { assetId: string; isArchived: boolean }) =>
      setManualAssetArchived(user!.uid, assetId, isArchived),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['manualAssets', user?.uid] });
    },
  });
}
