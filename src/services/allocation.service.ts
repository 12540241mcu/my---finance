import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  DEFAULT_REBALANCE_THRESHOLD_BPS,
  validateAllocationTargets,
} from '@/domain/allocation';
import { useAuth } from '@/features/auth/AuthContext';
import { getFirebaseDb } from '@/lib/firebase';
import { firestorePaths, timestampToEpochMs } from '@/lib/firestore-paths';
import type {
  AllocationTargetDoc,
  AllocationTargetItem,
  BasisPoints,
} from '@/types/finance';

export async function getAllocationTarget(
  uid: string,
): Promise<AllocationTargetDoc | null> {
  const db = getFirebaseDb();
  const snap = await getDoc(doc(db, firestorePaths.allocationTargetDefault(uid)));
  if (!snap.exists()) return null;

  const data = snap.data();
  const now = Date.now();
  return {
    id: 'default',
    items: (data.items as AllocationTargetItem[]) ?? [],
    totalBps: Number(data.totalBps ?? 10000),
    rebalanceThresholdBps: Number(
      data.rebalanceThresholdBps ?? DEFAULT_REBALANCE_THRESHOLD_BPS,
    ),
    createdAt: timestampToEpochMs(data.createdAt, now),
    updatedAt: timestampToEpochMs(data.updatedAt, now),
  };
}

export async function saveAllocationTarget(
  uid: string,
  input: {
    items: AllocationTargetItem[];
    rebalanceThresholdBps: BasisPoints;
  },
): Promise<void> {
  const validation = validateAllocationTargets(input.items);
  if (!validation.valid) {
    throw new Error(validation.error ?? '目標配置總和必須為 100%');
  }

  const db = getFirebaseDb();
  const ref = doc(db, firestorePaths.allocationTargetDefault(uid));
  const existing = await getDoc(ref);

  const payload = {
    items: input.items,
    totalBps: validation.totalBps,
    rebalanceThresholdBps: Math.round(input.rebalanceThresholdBps),
    updatedAt: serverTimestamp(),
  };

  if (existing.exists()) {
    await updateDoc(ref, payload);
  } else {
    await setDoc(ref, {
      ...payload,
      createdAt: serverTimestamp(),
    });
  }
}

export function useAllocationTarget() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['allocationTarget', user?.uid],
    queryFn: () => getAllocationTarget(user!.uid),
    enabled: Boolean(user),
  });
}

export function useSaveAllocationTarget() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      items: AllocationTargetItem[];
      rebalanceThresholdBps: BasisPoints;
    }) => saveAllocationTarget(user!.uid, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['allocationTarget', user?.uid] });
    },
  });
}
