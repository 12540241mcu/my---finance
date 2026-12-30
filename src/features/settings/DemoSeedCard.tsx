import { useState } from 'react';
import { CheckCircle2, Database, Sparkles, Trash2 } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import {
  isReviewerEmail,
  useClearDemoData,
  useSeedDemoData,
} from '@/services/demo-seed.service';

/**
 * 出現於「更多」頁的示範測試資料管理卡：
 * - 所有示範資料皆建立於登入者自己的 users/{uid} 空間，不影響其他帳號。
 * - 重複載入具冪等性，清除時僅移除 demo_* 示範項目，不刪使用者自建資料。
 */
export function DemoSeedCard() {
  const { user } = useAuth();
  const seedMutation = useSeedDemoData();
  const clearMutation = useClearDemoData();
  const [status, setStatus] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isBusy = seedMutation.isPending || clearMutation.isPending;

  const handleSeed = async () => {
    setStatus(null);
    setErrorMsg(null);
    try {
      const res = await seedMutation.mutateAsync();
      setStatus(
        `已載入完整示範資料（${res.accountsCount} 個帳戶、${res.transactionsCount} 筆收支、${res.tradesCount} 筆投資交易、${res.snapshotsCount} 筆歷史快照、本月預算、週期規則與資產配置目標）。`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '載入示範資料失敗');
    }
  };

  const handleClear = async () => {
    setStatus(null);
    setErrorMsg(null);
    try {
      await clearMutation.mutateAsync();
      setStatus('已清除所有 demo_* 示範項目（保留您自行建立的資料）。');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '清除示範資料失敗');
    }
  };

  return (
    <section className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-[#141414]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
          <Database className="h-4 w-4 text-neutral-900 dark:text-white" />
          評測與示範測試資料
        </div>
        {isReviewerEmail(user?.email) && (
          <span className="rounded-full bg-neutral-950 px-2 py-0.5 text-[10px] font-semibold text-white dark:bg-white dark:text-neutral-950">
            評測帳號
          </span>
        )}
      </div>

      <p className="text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
        於您個人專屬帳本內一鍵建立示範資料（含上月／本月記帳、80%/100%
        預算進度、待入帳週期收支、資產配置目標、`0052.TW`／`0050.TW`／`00679B.TWO`
        投資紀錄與歷史淨值快照），方便快速測試完整功能且完全隔離他人資料。
      </p>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!user || isBusy}
          onClick={() => void handleSeed()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-neutral-950 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
        >
          <Sparkles className="h-3.5 w-3.5" />
          {seedMutation.isPending ? '載入示範資料中...' : '一鍵載入示範資料'}
        </button>

        <button
          type="button"
          disabled={!user || isBusy}
          onClick={() => void handleClear()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 px-3 py-2 text-xs font-semibold text-neutral-700 transition hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
        >
          <Trash2 className="h-3.5 w-3.5" />
          {clearMutation.isPending ? '清除中...' : '清除示範資料'}
        </button>
      </div>

      {status && (
        <p className="flex items-start gap-1.5 rounded-xl bg-neutral-100 px-3 py-2 text-xs text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>{status}</span>
        </p>
      )}

      {errorMsg && (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {errorMsg}
        </p>
      )}
    </section>
  );
}

interface ReviewerDemoBannerProps {
  /** 當帳本尚無任何交易與投資紀錄時顯示快捷載入橫幅 */
  isEmptyLedger: boolean;
}

/**
 * 專屬給評測帳號（willy117@gmail.com）且帳本尚為空白時的首頁歡迎橫幅，
 * 一鍵即可在評測帳號獨立空間建立完整體驗資料。
 */
export function ReviewerDemoBanner({ isEmptyLedger }: ReviewerDemoBannerProps) {
  const { user } = useAuth();
  const seedMutation = useSeedDemoData();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isReviewerEmail(user?.email) || !isEmptyLedger) {
    return null;
  }

  const handleQuickSeed = async () => {
    setErrorMsg(null);
    try {
      await seedMutation.mutateAsync();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '載入示範資料失敗');
    }
  };

  return (
    <section className="wn-card space-y-2.5 rounded-2xl border-neutral-300 p-4 dark:border-neutral-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold text-neutral-950 dark:text-white">
            歡迎評測 WealthNote（{user?.email}）
          </p>
          <p className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
            目前為全新的獨立測試帳本。點擊右側按鈕即可一鍵載入示範資料，立即體驗上月對比、預算提醒、週期收支、資產配置與
            0052 投資績效（隨時可於「更多」頁清除）。
          </p>
        </div>

        <button
          type="button"
          disabled={seedMutation.isPending}
          onClick={() => void handleQuickSeed()}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-neutral-950 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
        >
          <Sparkles className="h-3.5 w-3.5" />
          {seedMutation.isPending ? '載入中...' : '一鍵載入評測示範資料'}
        </button>
      </div>

      {errorMsg && (
        <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
          {errorMsg}
        </p>
      )}
    </section>
  );
}
