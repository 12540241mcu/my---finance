import { ShieldCheck, TrendingUp, Wallet } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';

export function LoginPage() {
  const { signInWithGoogle, error, loading } = useAuth();

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-between px-6 py-12">
      <div className="space-y-6 pt-4">
        <div className="wn-hero-card rounded-3xl p-6">
          <div className="flex items-center justify-between">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white text-lg font-black tracking-tighter text-neutral-950">
              W
            </span>
            <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[10px] font-medium tracking-wider text-neutral-200 uppercase">
              Personal Finance
            </span>
          </div>
          <h1 className="mt-6 text-3xl font-bold tracking-tight text-white">
            WealthNote
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-neutral-300">
            免費、無廣告、隱私優先的個人資產與投資績效管理系統
          </p>
        </div>

        <ul className="space-y-3">
          <li className="wn-card flex items-start gap-3.5 rounded-2xl p-4">
            <span className="mt-0.5 rounded-xl bg-neutral-100 p-2 text-neutral-900 dark:bg-neutral-800 dark:text-white">
              <Wallet className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-neutral-950 dark:text-white">
                10 秒單手快速記帳
              </p>
              <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                支援離線快取，斷網也能記帳，恢復連線自動同步
              </p>
            </div>
          </li>
          <li className="wn-card flex items-start gap-3.5 rounded-2xl p-4">
            <span className="mt-0.5 rounded-xl bg-neutral-100 p-2 text-neutral-900 dark:bg-neutral-800 dark:text-white">
              <TrendingUp className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-neutral-950 dark:text-white">
                可追溯的投資績效（含 XIRR）
              </p>
              <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                所有報酬皆由交易紀錄依平均成本法計算，附公式與報價日期
              </p>
            </div>
          </li>
          <li className="wn-card flex items-start gap-3.5 rounded-2xl p-4">
            <span className="mt-0.5 rounded-xl bg-neutral-100 p-2 text-neutral-900 dark:bg-neutral-800 dark:text-white">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-neutral-950 dark:text-white">
                資料完全屬於自己
              </p>
              <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                零廣告、零追蹤，隨時可匯出 JSON/CSV 或一鍵刪除全部資料
              </p>
            </div>
          </li>
        </ul>
      </div>

      <div className="space-y-3 pt-6 pb-2">
        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={() => void signInWithGoogle()}
          disabled={loading}
          className="flex w-full items-center justify-center gap-3 rounded-2xl bg-neutral-950 px-5 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-neutral-800 active:scale-[0.99] disabled:opacity-60 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
        >
          <span>使用 Google 帳號登入</span>
        </button>

        <p className="text-center text-xs text-neutral-400 dark:text-neutral-500">
          僅用於識別個人專屬雲端帳本，不索取額外 Google 權限
        </p>
      </div>
    </main>
  );
}
