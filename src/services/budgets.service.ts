import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  type DocumentData,
} from 'firebase/firestore';
import { useAuth } from '@/features/auth/AuthContext';
import { toBudgetKey } from '@/lib/date';
import { getFirebaseDb } from '@/lib/firebase';
import { firestorePaths, timestampToEpochMs } from '@/lib/firestore-paths';
import type {
  BudgetKey,
  MinorUnit,
  MonthKey,
  MonthlyBudgetDoc,
} from '@/types/finance';

function sanitizeCategoryBudgets(
  raw: Readonly<Record<string, unknown>> | null | undefined,
): Record<string, MinorUnit> {
  const result: Record<string, MinorUnit> = {};
  if (!raw || typeof raw !== 'object') return result;

  for (const [categoryId, value] of Object.entries(raw)) {
    const num = Math.round(Number(value));
    if (categoryId && Number.isSafeInteger(num) && num > 0) {
      result[categoryId] = num;
    }
  }
  return result;
}

function mapBudgetData(id: BudgetKey, data: DocumentData): MonthlyBudgetDoc {
  const now = Date.now();
  const isDefault = id === 'default';
  return {
    id,
    budgetKey: String(data.budgetKey ?? id),
    monthKey: isDefault
      ? null
      : typeof data.monthKey === 'string'
        ? data.monthKey
        : `${id.slice(0, 4)}-${id.slice(4, 6)}`,
    currency: 'TWD',
    totalBudgetMinor: Math.max(0, Math.round(Number(data.totalBudgetMinor ?? 0))),
    categoryBudgets: sanitizeCategoryBudgets(
      data.categoryBudgets as Record<string, unknown> | undefined,
    ),
    createdAt: timestampToEpochMs(data.createdAt, now),
    updatedAt: timestampToEpochMs(data.updatedAt, now),
  };
}

export async function getBudgetByKey(
  uid: string,
  budgetKey: BudgetKey,
): Promise<MonthlyBudgetDoc | null> {
  const db = getFirebaseDb();
  const ref = doc(db, firestorePaths.budgetDoc(uid, budgetKey));
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  return mapBudgetData(snap.id, snap.data());
}

export async function getMonthlyBudget(
  uid: string,
  monthKey: MonthKey,
): Promise<MonthlyBudgetDoc | null> {
  return getBudgetByKey(uid, toBudgetKey(monthKey));
}

export async function getDefaultBudget(
  uid: string,
): Promise<MonthlyBudgetDoc | null> {
  return getBudgetByKey(uid, 'default');
}

export interface BudgetWriteInput {
  totalBudgetMinor: MinorUnit;
  categoryBudgets: Record<string, MinorUnit>;
}

async function upsertBudgetDoc(
  uid: string,
  budgetKey: BudgetKey,
  monthKey: MonthKey | null,
  input: BudgetWriteInput,
): Promise<void> {
  const db = getFirebaseDb();
  const ref = doc(db, firestorePaths.budgetDoc(uid, budgetKey));
  const existing = await getDoc(ref);

  const totalBudgetMinor = Math.max(0, Math.round(input.totalBudgetMinor));
  const categoryBudgets = sanitizeCategoryBudgets(input.categoryBudgets);

  if (Object.keys(categoryBudgets).length > 100) {
    throw new Error('單月分類預算項目最多 100 項');
  }

  const basePayload = {
    budgetKey,
    monthKey,
    currency: 'TWD' as const,
    totalBudgetMinor,
    categoryBudgets,
    updatedAt: serverTimestamp(),
  };

  if (existing.exists()) {
    await updateDoc(ref, basePayload);
  } else {
    await setDoc(ref, {
      ...basePayload,
      createdAt: serverTimestamp(),
    });
  }
}

export async function saveMonthlyBudget(
  uid: string,
  monthKey: MonthKey,
  input: BudgetWriteInput & { alsoSaveAsDefault?: boolean },
): Promise<void> {
  const budgetKey = toBudgetKey(monthKey);
  await upsertBudgetDoc(uid, budgetKey, monthKey, input);
  if (input.alsoSaveAsDefault) {
    await upsertBudgetDoc(uid, 'default', null, input);
  }
}

export async function saveDefaultBudget(
  uid: string,
  input: BudgetWriteInput,
): Promise<void> {
  await upsertBudgetDoc(uid, 'default', null, input);
}

export async function deleteMonthlyBudget(
  uid: string,
  monthKey: MonthKey,
): Promise<void> {
  const db = getFirebaseDb();
  const ref = doc(db, firestorePaths.budgetDoc(uid, toBudgetKey(monthKey)));
  await deleteDoc(ref);
}

export function useMonthlyBudget(monthKey: MonthKey) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['budgets', user?.uid, monthKey],
    queryFn: () => getMonthlyBudget(user!.uid, monthKey),
    enabled: Boolean(user),
  });
}

export function useDefaultBudget() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['budgets', user?.uid, 'default'],
    queryFn: () => getDefaultBudget(user!.uid),
    enabled: Boolean(user),
  });
}

/**
 * 取得指定月份實際生效的預算：優先採用該月專屬設定（budgets/{yyyymm}），
 * 若當月尚未設定則自動套用預設模板（budgets/default）。
 */
export function useEffectiveMonthlyBudget(monthKey: MonthKey) {
  const monthQuery = useMonthlyBudget(monthKey);
  const defaultQuery = useDefaultBudget();

  const monthBudget = monthQuery.data ?? null;
  const defaultBudget = defaultQuery.data ?? null;

  const effectiveBudget = monthBudget ?? defaultBudget;
  const source: 'month' | 'default' | 'none' = monthBudget
    ? 'month'
    : defaultBudget
      ? 'default'
      : 'none';

  return {
    effectiveBudget,
    monthBudget,
    defaultBudget,
    source,
    isLoading: monthQuery.isLoading || defaultQuery.isLoading,
  };
}

export function useSaveMonthlyBudget() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      monthKey,
      totalBudgetMinor,
      categoryBudgets,
      alsoSaveAsDefault,
    }: {
      monthKey: MonthKey;
      totalBudgetMinor: MinorUnit;
      categoryBudgets: Record<string, MinorUnit>;
      alsoSaveAsDefault?: boolean;
    }) =>
      saveMonthlyBudget(user!.uid, monthKey, {
        totalBudgetMinor,
        categoryBudgets,
        alsoSaveAsDefault,
      }),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({
        queryKey: ['budgets', user?.uid, vars.monthKey],
      });
      if (vars.alsoSaveAsDefault) {
        void queryClient.invalidateQueries({
          queryKey: ['budgets', user?.uid, 'default'],
        });
      }
    },
  });
}

export function useSaveDefaultBudget() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: BudgetWriteInput) => saveDefaultBudget(user!.uid, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['budgets', user?.uid, 'default'],
      });
    },
  });
}

export function useDeleteMonthlyBudget() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (monthKey: MonthKey) => deleteMonthlyBudget(user!.uid, monthKey),
    onSuccess: (_data, monthKey) => {
      void queryClient.invalidateQueries({
        queryKey: ['budgets', user?.uid, monthKey],
      });
    },
  });
}
