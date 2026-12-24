import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { ModalSheet } from '@/components/ui/ModalSheet';
import {
  useCategories,
  useCreateCategory,
  useDeleteCategoryIfUnused,
  useReorderCategories,
  useSetCategoryArchived,
  useUpdateCategory,
} from '@/services/categories.service';
import type { Category, CategoryKind } from '@/types/finance';

const COLOR_SWATCHES = [
  '#f97316',
  '#3b82f6',
  '#14b8a6',
  '#a855f7',
  '#6366f1',
  '#ef4444',
  '#16a34a',
  '#eab308',
  '#0ea5e9',
  '#64748b',
];

export function CategoriesPage() {
  const { data: categories = [], isLoading } = useCategories();
  const createMutation = useCreateCategory();
  const updateMutation = useUpdateCategory();
  const archiveMutation = useSetCategoryArchived();
  const reorderMutation = useReorderCategories();
  const deleteMutation = useDeleteCategoryIfUnused();

  const [kind, setKind] = useState<CategoryKind>('expense');
  const [showArchived, setShowArchived] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState(COLOR_SWATCHES[0]);
  const [actionError, setActionError] = useState<string | null>(null);

  const filtered = useMemo(
    () =>
      categories
        .filter((c) => c.kind === kind && c.isArchived === showArchived)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [categories, kind, showArchived],
  );

  const openCreate = () => {
    setEditing(null);
    setName('');
    setColor(COLOR_SWATCHES[0]);
    setActionError(null);
    setSheetOpen(true);
  };

  const openEdit = (cat: Category) => {
    setEditing(cat);
    setName(cat.name);
    setColor(cat.color ?? COLOR_SWATCHES[0]);
    setActionError(null);
    setSheetOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setActionError(null);

    try {
      if (editing) {
        await updateMutation.mutateAsync({
          categoryId: editing.id,
          name: trimmed,
          color,
        });
      } else {
        const sameKindCount = categories.filter((c) => c.kind === kind).length;
        await createMutation.mutateAsync({
          name: trimmed,
          kind,
          color,
          sortOrder: sameKindCount,
        });
      }
      setSheetOpen(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '儲存分類失敗');
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= filtered.length) return;
    const ids = filtered.map((c) => c.id);
    [ids[index], ids[targetIndex]] = [ids[targetIndex], ids[index]];
    await reorderMutation.mutateAsync(ids);
  };

  const handleDelete = async (cat: Category) => {
    setActionError(null);
    try {
      await deleteMutation.mutateAsync(cat.id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '刪除分類失敗');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Link
            to="/more"
            aria-label="返回更多"
            className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-200/70 dark:text-neutral-400 dark:hover:bg-neutral-800"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <h1 className="text-base font-bold text-neutral-900 dark:text-white">
            分類管理
          </h1>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1 rounded-xl bg-neutral-950 px-3 py-1.5 text-xs font-semibold text-white dark:bg-white dark:text-neutral-950"
        >
          <Plus className="h-3.5 w-3.5" />
          新增分類
        </button>
      </div>

      {/* 支出 / 收入切換 + 封存切換 */}
      <div className="flex items-center justify-between gap-2">
        <div className="grid grid-cols-2 rounded-xl bg-neutral-200/70 p-1 dark:bg-neutral-800">
          {(['expense', 'income'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setKind(k);
                setActionError(null);
              }}
              className={
                kind === k
                  ? 'rounded-lg bg-white px-4 py-1.5 text-xs font-semibold text-neutral-900 shadow-2xs dark:bg-[#141414] dark:text-white'
                  : 'px-4 py-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-400'
              }
            >
              {k === 'expense' ? '支出分類' : '收入分類'}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowArchived((v) => !v)}
          className="rounded-full border border-neutral-200 px-3 py-1 text-xs text-neutral-600 dark:border-neutral-700 dark:text-neutral-300"
        >
          {showArchived ? '檢視使用中' : '檢視已封存'}
        </button>
      </div>

      {actionError && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          {actionError}
        </div>
      )}

      {isLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-14 animate-pulse rounded-xl bg-neutral-200/70 dark:bg-neutral-800/70"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">
          {showArchived ? '此類型目前沒有已封存分類' : '尚未建立分類'}
        </div>
      ) : (
        <ul className="divide-y divide-neutral-100 overflow-hidden rounded-2xl border border-neutral-200 bg-white dark:divide-neutral-800 dark:border-neutral-800 dark:bg-[#141414]">
          {filtered.map((cat, idx) => (
            <li
              key={cat.id}
              className="flex items-center justify-between gap-2 px-4 py-3"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className="h-3.5 w-3.5 shrink-0 rounded-full"
                  style={{ backgroundColor: cat.color ?? '#64748b' }}
                />
                <span className="truncate text-sm font-medium text-neutral-900 dark:text-white">
                  {cat.name}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {!showArchived && (
                  <>
                    <button
                      type="button"
                      aria-label="上移"
                      disabled={idx === 0 || reorderMutation.isPending}
                      onClick={() => void handleMove(idx, -1)}
                      className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 disabled:opacity-30 dark:text-neutral-400 dark:hover:bg-neutral-800"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="下移"
                      disabled={idx === filtered.length - 1 || reorderMutation.isPending}
                      onClick={() => void handleMove(idx, 1)}
                      className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 disabled:opacity-30 dark:text-neutral-400 dark:hover:bg-neutral-800"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  aria-label="改名"
                  onClick={() => openEdit(cat)}
                  className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
                >
                  <Pencil className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  aria-label={cat.isArchived ? '復原' : '封存'}
                  onClick={() =>
                    archiveMutation.mutate({
                      categoryId: cat.id,
                      isArchived: !cat.isArchived,
                    })
                  }
                  className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
                >
                  {cat.isArchived ? (
                    <ArchiveRestore className="h-4 w-4" />
                  ) : (
                    <Archive className="h-4 w-4" />
                  )}
                </button>

                <button
                  type="button"
                  aria-label="刪除未使用分類"
                  onClick={() => void handleDelete(cat)}
                  className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <p className="text-xs text-neutral-500 dark:text-neutral-400">
        提示：已用於記帳的分類為保護歷史報表，系統會自動阻擋刪除，請改用「封存」。
      </p>

      <ModalSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title={editing ? '編輯分類' : `新增${kind === 'expense' ? '支出' : '收入'}分類`}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              分類名稱 *
            </span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={40}
              placeholder="例如：咖啡零食、房租、家教收入"
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
              required
            />
          </label>

          <div className="space-y-2">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              代表色
            </span>
            <div className="flex flex-wrap gap-2">
              {COLOR_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setColor(hex)}
                  aria-label={`選擇顏色 ${hex}`}
                  className="h-8 w-8 rounded-full transition"
                  style={{
                    backgroundColor: hex,
                    outline: color === hex ? '3px solid #171717' : 'none',
                    outlineOffset: '2px',
                  }}
                />
              ))}
            </div>
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSheetOpen(false)}
              className="flex-1 rounded-xl border border-neutral-200 py-2.5 text-sm font-medium text-neutral-700 dark:border-neutral-700 dark:text-neutral-200"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending || updateMutation.isPending}
              className="flex-1 rounded-xl bg-neutral-950 py-2.5 text-sm font-semibold text-white disabled:opacity-60 dark:bg-white dark:text-neutral-950"
            >
              儲存
            </button>
          </div>
        </form>
      </ModalSheet>
    </div>
  );
}
