import { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Download,
  RefreshCw,
  Share,
  Smartphone,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { usePwa } from '@/features/pwa/PwaContext';

function formatSyncTime(epochMs: number | null): string | null {
  if (!epochMs) return null;
  return new Intl.DateTimeFormat('zh-TW', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(epochMs));
}

export function PwaInstallCard() {
  const {
    syncStatus,
    lastSyncedAt,
    needRefresh,
    isUpdating,
    applyUpdate,
    checkForUpdates,
    isStandalone,
    isIos,
    canPromptInstall,
    promptInstall,
  } = usePwa();

  const [installFeedback, setInstallFeedback] = useState<string | null>(null);
  const [checkFeedback, setCheckFeedback] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [showManualGuide, setShowManualGuide] = useState(isIos);

  const syncedTimeText = formatSyncTime(lastSyncedAt);

  const handleInstallClick = async () => {
    setInstallFeedback(null);
    const outcome = await promptInstall();
    if (outcome === 'accepted') {
      setInstallFeedback('已開始安裝 WealthNote，完成後即可從主畫面開啟。');
    } else if (outcome === 'dismissed') {
      setInstallFeedback('已取消安裝，您隨時可再點擊按鈕或透過瀏覽器選單安裝。');
    } else {
      setShowManualGuide(true);
      setInstallFeedback('此瀏覽器目前未觸發自動安裝視窗，請參考下方手動加入主畫面步驟。');
    }
  };

  const handleCheckUpdate = async () => {
    setChecking(true);
    setCheckFeedback(null);
    try {
      const result = await checkForUpdates();
      if (result === 'unsupported') {
        setCheckFeedback('開發模式或此環境尚未啟用 Service Worker（正式建置後將自動啟用）。');
      } else {
        setCheckFeedback('已完成版本檢查；若有新版本將顯示「立即更新」按鈕。');
      }
    } catch {
      setCheckFeedback('檢查更新失敗，請確認網路連線正常。');
    } finally {
      setChecking(false);
    }
  };

  return (
    <section
      id="pwa"
      className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-[#141414]"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
          <Smartphone className="h-4 w-4 text-neutral-900 dark:text-white" />
          App 安裝與離線同步
        </div>
        {isStandalone && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
            <CheckCircle2 className="h-3 w-3" />
            已安裝模式
          </span>
        )}
      </div>

      {/* 1. 連線與 Firestore 同步狀態 */}
      <div
        className={cn(
          'flex items-start justify-between gap-3 rounded-xl border p-3 text-xs',
          syncStatus === 'offline'
            ? 'border-amber-200 bg-amber-50/70 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200'
            : 'border-neutral-200/80 bg-neutral-50/70 text-neutral-800 dark:border-neutral-800 dark:bg-neutral-900/60 dark:text-neutral-200',
        )}
      >
        <div className="flex items-start gap-2.5">
          {syncStatus === 'offline' ? (
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          ) : syncStatus === 'syncing' ? (
            <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-neutral-700 dark:text-neutral-200" />
          ) : (
            <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          )}

          <div>
            <p className="font-semibold">
              {syncStatus === 'offline'
                ? '離線記帳中'
                : syncStatus === 'syncing'
                  ? 'Firestore 雲端同步中...'
                  : '已連線 · Firestore 同步正常'}
            </p>
            <p className="mt-0.5 text-[11px] opacity-80">
              {syncStatus === 'offline'
                ? '新增或編輯的交易已暫存於本機 IndexedDB，恢復連線後將自動同步且不重複寫入。'
                : syncedTimeText
                  ? `最近同步時間：${syncedTimeText}（已啟用本機離線快取）`
                  : '已啟用本機 IndexedDB 離線快取與多分頁同步。'}
            </p>
          </div>
        </div>
      </div>

      {/* 2. 版本更新檢查 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200/80 px-3.5 py-2.5 text-xs dark:border-neutral-800">
        <div>
          <p className="font-semibold text-neutral-900 dark:text-white">
            {needRefresh ? '偵測到新版本' : '應用程式版本'}
          </p>
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
            {needRefresh
              ? '點擊「立即更新」即可重新載入最新介面與計算邏輯。'
              : 'Service Worker 會於背景自動檢查新版本。'}
          </p>
        </div>

        {needRefresh ? (
          <button
            type="button"
            disabled={isUpdating}
            onClick={() => void applyUpdate()}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-neutral-950 px-3 py-1.5 text-xs font-semibold text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {isUpdating ? '更新中...' : '立即更新'}
          </button>
        ) : (
          <button
            type="button"
            disabled={checking || syncStatus === 'offline'}
            onClick={() => void handleCheckUpdate()}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-neutral-200 px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', checking && 'animate-spin')} />
            {checking ? '檢查中...' : '檢查更新'}
          </button>
        )}
      </div>

      {checkFeedback && (
        <p className="rounded-xl bg-neutral-100 px-3 py-2 text-xs text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
          {checkFeedback}
        </p>
      )}

      {/* 3. 安裝至主畫面（Chrome / Edge 原生按鈕 ＋ iOS Safari 圖文步驟） */}
      {!isStandalone && (
        <div className="space-y-2.5 border-t border-neutral-100 pt-3 dark:border-neutral-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-neutral-900 dark:text-white">
                安裝 App 至主畫面
              </p>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                全螢幕獨立視窗開啟，記帳更快速、支援離線啟動。
              </p>
            </div>

            {canPromptInstall && (
              <button
                type="button"
                onClick={() => void handleInstallClick()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-neutral-950 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-neutral-800 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
              >
                <Download className="h-3.5 w-3.5" />
                安裝至主畫面
              </button>
            )}
          </div>

          {installFeedback && (
            <p className="rounded-xl bg-neutral-100 px-3 py-2 text-xs text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
              {installFeedback}
            </p>
          )}

          {/* 手動安裝指引（iOS Safari 預設展開，桌面／Android 可展開查看） */}
          <div className="overflow-hidden rounded-xl border border-neutral-200/80 dark:border-neutral-800">
            <button
              type="button"
              onClick={() => setShowManualGuide((v) => !v)}
              className="flex w-full items-center justify-between bg-neutral-50 px-3.5 py-2 text-xs font-semibold text-neutral-700 dark:bg-neutral-900/70 dark:text-neutral-200"
            >
              <span>
                {isIos
                  ? 'iOS Safari 加入主畫面步驟'
                  : '查看 iOS Safari / Chrome / Edge 安裝步驟'}
              </span>
              {showManualGuide ? (
                <ChevronUp className="h-4 w-4 text-neutral-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-neutral-400" />
              )}
            </button>

            {showManualGuide && (
              <div className="space-y-3 p-3.5 text-xs text-neutral-600 dark:text-neutral-300">
                <div className="space-y-1.5">
                  <p className="font-semibold text-neutral-900 dark:text-white">
                    iPhone / iPad（Safari）
                  </p>
                  <ol className="list-decimal space-y-1 pl-4 leading-relaxed">
                    <li>
                      請確認使用系統內建 <strong>Safari</strong> 瀏覽器開啟
                      WealthNote。
                    </li>
                    <li>
                      點擊底部（或頂部）工具列的{' '}
                      <span className="inline-flex items-center gap-0.5 rounded bg-neutral-100 px-1.5 py-0.5 font-semibold text-neutral-900 dark:bg-neutral-800 dark:text-white">
                        <Share className="h-3 w-3" /> 分享
                      </span>{' '}
                      按鈕。
                    </li>
                    <li>
                      向下滑動並選擇 <strong>「加入主畫面」</strong>。
                    </li>
                    <li>
                      確認名稱為 <strong>WealthNote</strong> 後點擊右上角{' '}
                      <strong>「新增」</strong> 即可完成。
                    </li>
                  </ol>
                </div>

                <div className="space-y-1 border-t border-neutral-100 pt-2.5 dark:border-neutral-800">
                  <p className="font-semibold text-neutral-900 dark:text-white">
                    Android / 電腦版（Chrome、Edge）
                  </p>
                  <p className="leading-relaxed">
                    點擊上方「安裝至主畫面」按鈕，或直接點擊網址列右側的「安裝」圖示（手機版為右上角選單
                    <strong className="mx-1">⋮</strong>→「安裝應用程式／加到主畫面」）。
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
