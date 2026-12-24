import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { useAuth } from '@/features/auth/AuthContext';
import { getFirebaseDb } from '@/lib/firebase';
import { extractDocMeta, firestorePaths } from '@/lib/firestore-paths';
import type { Category, CategoryKind } from '@/types/finance';

function mapCategoryDoc(snap: QueryDocumentSnapshot<DocumentData>): Category {
  const data = snap.data();
  const meta = extractDocMeta(snap);
  return {
    ...meta,
    name: String(data.name),
    kind: data.kind as CategoryKind,
    icon: (data.icon as string | null | undefined) ?? null,
    color: (data.color as string | null | undefined) ?? null,
    sortOrder: Number(data.sortOrder ?? 0),
    isArchived: Boolean(data.isArchived ?? false),
  };
}

export async function listCategories(uid: string): Promise<Category[]> {
  const db = getFirebaseDb();
  const q = query(
    collection(db, firestorePaths.categories(uid)),
    orderBy('sortOrder', 'asc'),
  );
  const snap = await getDocs(q);
  return snap.docs.map(mapCategoryDoc);
}

export async function createCategory(
  uid: string,
  input: { name: string; kind: CategoryKind; color: string; sortOrder: number },
): Promise<string> {
  const db = getFirebaseDb();
  const ref = await addDoc(collection(db, firestorePaths.categories(uid)), {
    name: input.name.trim(),
    kind: input.kind,
    icon: null,
    color: input.color,
    sortOrder: input.sortOrder,
    isArchived: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateCategory(
  uid: string,
  categoryId: string,
  input: { name: string; color: string },
): Promise<void> {
  const db = getFirebaseDb();
  await updateDoc(doc(db, firestorePaths.categoryDoc(uid, categoryId)), {
    name: input.name.trim(),
    color: input.color,
    updatedAt: serverTimestamp(),
  });
}

export async function setCategoryArchived(
  uid: string,
  categoryId: string,
  isArchived: boolean,
): Promise<void> {
  const db = getFirebaseDb();
  await updateDoc(doc(db, firestorePaths.categoryDoc(uid, categoryId)), {
    isArchived,
    updatedAt: serverTimestamp(),
  });
}

export async function reorderCategories(
  uid: string,
  orderedIds: string[],
): Promise<void> {
  const db = getFirebaseDb();
  const batch = writeBatch(db);
  orderedIds.forEach((id, index) => {
    batch.update(doc(db, firestorePaths.categoryDoc(uid, id)), {
      sortOrder: index,
      updatedAt: serverTimestamp(),
    });
  });
  await batch.commit();
}

/**
 * 依 PRD F1 規則：已使用的分類不可刪除，須先檢查 transactions 是否存在該 categoryId。
 */
export async function deleteCategoryIfUnused(
  uid: string,
  categoryId: string,
): Promise<void> {
  const db = getFirebaseDb();
  const usedQuery = query(
    collection(db, firestorePaths.transactions(uid)),
    where('categoryId', '==', categoryId),
    limit(1),
  );
  const usedSnap = await getDocs(usedQuery);
  if (!usedSnap.empty) {
    throw new Error('此分類已有記帳紀錄，不可刪除，請改用「封存」以保留歷史報表完整');
  }

  await deleteDoc(doc(db, firestorePaths.categoryDoc(uid, categoryId)));
}

export function useCategories() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['categories', user?.uid],
    queryFn: () => listCategories(user!.uid),
    enabled: Boolean(user),
  });
}

export function useCreateCategory() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      name: string;
      kind: CategoryKind;
      color: string;
      sortOrder: number;
    }) => createCategory(user!.uid, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['categories', user?.uid] });
    },
  });
}

export function useUpdateCategory() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      categoryId,
      name,
      color,
    }: {
      categoryId: string;
      name: string;
      color: string;
    }) => updateCategory(user!.uid, categoryId, { name, color }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['categories', user?.uid] });
    },
  });
}

export function useSetCategoryArchived() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      categoryId,
      isArchived,
    }: {
      categoryId: string;
      isArchived: boolean;
    }) => setCategoryArchived(user!.uid, categoryId, isArchived),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['categories', user?.uid] });
    },
  });
}

export function useReorderCategories() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (orderedIds: string[]) => reorderCategories(user!.uid, orderedIds),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['categories', user?.uid] });
    },
  });
}

export function useDeleteCategoryIfUnused() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (categoryId: string) => deleteCategoryIfUnused(user!.uid, categoryId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['categories', user?.uid] });
    },
  });
}
