import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Cloud,
  RefreshCw,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { usePwa } from '@/features/pwa/PwaContext';

/**
 * 頂部狀態列右側的精簡連線／Firestore 同步狀態膠囊 + 快速更新按鈕。
 */
export function HeaderSyncStatus() {
  const { syncStatus, needRefresh, isUpdating, applyUpdate } = usePwa();

  return (
    <div className="flex items-center gap-1.5">
      {needRefresh && (
        <button
          type="button"
          disabled={isUpdating}
          onClick={() => void applyUpdate()}
          className="inline-flex items-center gap-1 rounded-full bg-neutral-950 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
        >
          <Sparkles className="h-3 w-3" />
          {isUpdating ? '更新中...' : '立即更新'}
        </button>
      )}

      <Link
        to="/more"
        title="查看連線同步與 App 安裝狀態"
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition',
          syncStatus === 'offline'
            ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200'
            : syncStatus === 'syncing'
              ? 'border-neutral-300 bg-neutral-100 text-neutral-800 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200'
              : 'border-neutral-200/90 bg-white text-neutral-600 hover:bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800',
        )}
      >
        {syncStatus === 'offline' ? (
          <>
            <WifiOff className="h-3 w-3 shrink-0" />
            <span>離線記帳中</span>
          </>
        ) : syncStatus === 'syncing' ? (
          <>
            <RefreshCw className="h-3 w-3 shrink-0 animate-spin" />
            <span>同步中</span>
          </>
        ) : (
          <>
            <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
            <span className="hidden sm:inline">已連線同步</span>
            <span className="sm:hidden">已連線</span>
          </>
        )}
      </Link>
    </div>
  );
}

/**
 * 出現於主內容頂部的 PWA 版本更新與離線就緒通知條（無狀態時不渲染）。
 */
export function PwaUpdateBanner() {
  const {
    needRefresh,
    offlineReady,
    isUpdating,
    applyUpdate,
    dismissUpdate,
    dismissOfflineReady,
  } = usePwa();

  if (!needRefresh && !offlineReady) return null;

  return (
    <div className="mb-4 space-y-2">
      {needRefresh && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-neutral-300 bg-neutral-950 px-4 py-3 text-xs text-white shadow-sm dark:border-neutral-700 dark:bg-white dark:text-neutral-950">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0" />
            <div>
              <p className="font-bold">WealthNote 有新版本可用</p>
              <p className="text-[11px] opacity-80">
                點擊立即更新以載入最新功能與修正。
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isUpdating}
              onClick={() => void applyUpdate()}
              className="rounded-xl bg-white px-3 py-1.5 text-xs font-bold text-neutral-950 transition hover:bg-neutral-200 disabled:opacity-50 dark:bg-neutral-950 dark:text-white dark:hover:bg-neutral-800"
            >
              {isUpdating ? '更新中...' : '立即更新'}
            </button>
            <button
              type="button"
              aria-label="稍後更新"
              onClick={dismissUpdate}
              className="rounded-lg p-1.5 opacity-75 hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {offlineReady && !needRefresh && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-200">
          <span className="inline-flex items-center gap-2 font-medium">
            <Cloud className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>
              <CheckCircle2 className="mr-1 inline h-3.5 w-3.5" />
              離線快取已就緒，斷網時仍可開啟 WealthNote 並離線記帳。
            </span>
          </span>
          <button
            type="button"
            aria-label="關閉離線就緒通知"
            onClick={dismissOfflineReady}
            className="shrink-0 rounded-lg p-1 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
