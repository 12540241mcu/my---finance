import { useCallback, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  type DocumentData,
} from 'firebase/firestore';
import {
  buildRecurringTransactionId,
  computeDueDatesForRule,
} from '@/domain/recurring';
import { useAuth } from '@/features/auth/AuthContext';
import { getTodayIsoDate, toMonthKey } from '@/lib/date';
import { getFirebaseDb } from '@/lib/firebase';
import { firestorePaths, timestampToEpochMs } from '@/lib/firestore-paths';
import type {
  CurrencyCode,
  IsoDateString,
  MinorUnit,
  RecurringFrequency,
  RecurringRule,
  Weekday,
} from '@/types/finance';

const AUTO_GENERATE_STORAGE_KEY = 'wn:recurring-auto-generate';

function mapRecurringRuleData(id: string, data: DocumentData): RecurringRule {
  const now = Date.now();
  const frequency = (data.frequency as RecurringFrequency) ?? 'monthly';
  return {
    id,
    title: String(data.title ?? ''),
    type: data.type === 'income' ? 'income' : 'expense',
    amountMinor: Math.max(1, Math.round(Number(data.amountMinor ?? 1))),
    currency: (data.currency as CurrencyCode) ?? 'TWD',
    categoryId: String(data.categoryId ?? ''),
    accountId: String(data.accountId ?? ''),
    frequency,
    dayOfMonth:
      frequency === 'monthly' && data.dayOfMonth != null
        ? Number(data.dayOfMonth)
        : null,
    dayOfWeek:
      frequency === 'weekly' && data.dayOfWeek != null
        ? (Number(data.dayOfWeek) as Weekday)
        : null,
    startDate: String(data.startDate),
    endDate: typeof data.endDate === 'string' ? data.endDate : null,
    isActive: Boolean(data.isActive ?? true),
    lastGeneratedDate:
      typeof data.lastGeneratedDate === 'string' ? data.lastGeneratedDate : null,
    note: typeof data.note === 'string' ? data.note : null,
    createdAt: timestampToEpochMs(data.createdAt, now),
    updatedAt: timestampToEpochMs(data.updatedAt, now),
  };
}

export async function listRecurringRules(uid: string): Promise<RecurringRule[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, firestorePaths.recurringRules(uid)),
    orderBy('createdAt', 'desc'),
  );
  const snap = await getDocs(q);
  return snap.docs.map((docSnap) =>
    mapRecurringRuleData(docSnap.id, docSnap.data()),
  );
}

export interface RecurringRuleWriteInput {
  title: string;
  type: 'expense' | 'income';
  amountMinor: MinorUnit;
  currency: CurrencyCode;
  categoryId: string;
  accountId: string;
  frequency: RecurringFrequency;
  dayOfMonth: number | null;
  dayOfWeek: Weekday | null;
  startDate: IsoDateString;
  endDate: IsoDateString | null;
  isActive: boolean;
  note?: string | null;
}

function buildRulePayload(input: RecurringRuleWriteInput) {
  const title = input.title.trim().slice(0, 80);
  if (!title) {
    throw new Error('請輸入週期項目名稱');
  }
  const amountMinor = Math.round(input.amountMinor);
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new Error('金額必須為大於 0 的整數');
  }
  if (input.endDate && input.endDate < input.startDate) {
    throw new Error('結束日不可早於起始日');
  }

  return {
    title,
    type: input.type,
    amountMinor,
    currency: input.currency,
    categoryId: input.categoryId,
    accountId: input.accountId,
    frequency: input.frequency,
    dayOfMonth:
      input.frequency === 'monthly'
        ? Math.min(31, Math.max(1, Math.round(input.dayOfMonth ?? 1)))
        : null,
    dayOfWeek:
      input.frequency === 'weekly'
        ? (Math.min(6, Math.max(0, Math.round(input.dayOfWeek ?? 1))) as Weekday)
        : null,
    startDate: input.startDate,
    endDate: input.endDate || null,
    isActive: Boolean(input.isActive),
    note: input.note?.trim().slice(0, 500) || null,
  };
}

export async function createRecurringRule(
  uid: string,
  input: RecurringRuleWriteInput,
): Promise<string> {
  const db = getFirebaseDb();
  const payload = buildRulePayload(input);
  const ref = await addDoc(collection(db, firestorePaths.recurringRules(uid)), {
    ...payload,
    lastGeneratedDate: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateRecurringRule(
  uid: string,
  ruleId: string,
  input: RecurringRuleWriteInput,
): Promise<void> {
  const db = getFirebaseDb();
  const payload = buildRulePayload(input);
  await updateDoc(doc(db, firestorePaths.recurringRuleDoc(uid, ruleId)), {
    ...payload,
    updatedAt: serverTimestamp(),
  });
}

export async function setRecurringRuleActive(
  uid: string,
  ruleId: string,
  isActive: boolean,
): Promise<void> {
  const db = getFirebaseDb();
  await updateDoc(doc(db, firestorePaths.recurringRuleDoc(uid, ruleId)), {
    isActive,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteRecurringRule(
  uid: string,
  ruleId: string,
): Promise<void> {
  const db = getFirebaseDb();
  await deleteDoc(doc(db, firestorePaths.recurringRuleDoc(uid, ruleId)));
}

export interface GenerateRecurringResult {
  createdCount: number;
  skippedCount: number;
  updatedRuleCount: number;
}

/**
 * 原子且冪等地為指定週期規則產生所有到期且尚未入帳之交易，並更新 lastGeneratedDate。
 * - 使用 Firestore Transaction 重新讀取規則最新狀態。
 * - 每筆交易使用確定性 ID（rec_{ruleId}_{yyyymmdd}），寫入前先檢查是否已存在，絕不重複入帳。
 */
export async function generateDueRecurringTransactions(
  uid: string,
  ruleIds: readonly string[],
  asOfDate: IsoDateString = getTodayIsoDate(),
): Promise<GenerateRecurringResult> {
  const db = getFirebaseDb();
  let createdCount = 0;
  let skippedCount = 0;
  let updatedRuleCount = 0;

  const uniqueRuleIds = Array.from(new Set(ruleIds));

  for (const ruleId of uniqueRuleIds) {
    const ruleRef = doc(db, firestorePaths.recurringRuleDoc(uid, ruleId));

    const outcome = await runTransaction(db, async (trx) => {
      const ruleSnap = await trx.get(ruleRef);
      if (!ruleSnap.exists()) {
        return { created: 0, skipped: 0, updated: false };
      }

      const rule = mapRecurringRuleData(ruleSnap.id, ruleSnap.data());
      if (!rule.isActive) {
        return { created: 0, skipped: 0, updated: false };
      }

      const dueDates = computeDueDatesForRule(rule, asOfDate);
      if (dueDates.length === 0) {
        return { created: 0, skipped: 0, updated: false };
      }

      // Firestore Transaction 規範：所有讀取皆須在寫入之前完成
      const checks = await Promise.all(
        dueDates.map(async (dueDate) => {
          const txId = buildRecurringTransactionId(rule.id, dueDate);
          const txRef = doc(db, firestorePaths.transactionDoc(uid, txId));
          const txSnap = await trx.get(txRef);
          return { dueDate, txRef, exists: txSnap.exists() };
        }),
      );

      let localCreated = 0;
      let localSkipped = 0;

      const composedNote = (
        rule.note?.trim() ? `${rule.title} · ${rule.note.trim()}` : rule.title
      ).slice(0, 500);

      for (const item of checks) {
        if (item.exists) {
          localSkipped += 1;
          continue;
        }
        trx.set(item.txRef, {
          type: rule.type,
          amountMinor: rule.amountMinor,
          currency: rule.currency,
          accountId: rule.accountId,
          categoryId: rule.categoryId,
          date: item.dueDate,
          monthKey: toMonthKey(item.dueDate),
          note: composedNote,
          tags: ['週期收支'],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        localCreated += 1;
      }

      const latestDate = dueDates[dueDates.length - 1];
      trx.update(ruleRef, {
        lastGeneratedDate: latestDate,
        updatedAt: serverTimestamp(),
      });

      return { created: localCreated, skipped: localSkipped, updated: true };
    });

    createdCount += outcome.created;
    skippedCount += outcome.skipped;
    if (outcome.updated) updatedRuleCount += 1;
  }

  return { createdCount, skippedCount, updatedRuleCount };
}

export function useRecurringRules() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['recurringRules', user?.uid],
    queryFn: () => listRecurringRules(user!.uid),
    enabled: Boolean(user),
  });
}

export function useCreateRecurringRule() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RecurringRuleWriteInput) =>
      createRecurringRule(user!.uid, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['recurringRules', user?.uid],
      });
    },
  });
}

export function useUpdateRecurringRule() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      ruleId,
      input,
    }: {
      ruleId: string;
      input: RecurringRuleWriteInput;
    }) => updateRecurringRule(user!.uid, ruleId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['recurringRules', user?.uid],
      });
    },
  });
}

export function useSetRecurringRuleActive() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ruleId, isActive }: { ruleId: string; isActive: boolean }) =>
      setRecurringRuleActive(user!.uid, ruleId, isActive),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['recurringRules', user?.uid],
      });
    },
  });
}

export function useDeleteRecurringRule() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ruleId: string) => deleteRecurringRule(user!.uid, ruleId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['recurringRules', user?.uid],
      });
    },
  });
}

export function useGenerateDueRecurring() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      ruleIds,
      asOfDate,
    }: {
      ruleIds: readonly string[];
      asOfDate?: IsoDateString;
    }) => generateDueRecurringTransactions(user!.uid, ruleIds, asOfDate),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['recurringRules', user?.uid],
      });
      void queryClient.invalidateQueries({
        queryKey: ['transactions', user?.uid],
      });
    },
  });
}

/**
 * 本機偏好：開啟 App 進入首頁／記帳頁時，是否自動將到期週期性收支寫入 transactions。
 * 預設 false（顯示「一鍵全部入帳」提示橫幅）；開啟後自動執行冪等寫入。
 */
export function useRecurringAutoGeneratePreference() {
  const [autoGenerate, setAutoGenerateState] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(AUTO_GENERATE_STORAGE_KEY) === 'true';
  });

  const setAutoGenerate = useCallback((next: boolean) => {
    setAutoGenerateState(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(
        AUTO_GENERATE_STORAGE_KEY,
        next ? 'true' : 'false',
      );
    }
  }, []);

  return { autoGenerate, setAutoGenerate };
}
