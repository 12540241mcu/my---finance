import { ShieldCheck, TrendingUp, Wallet } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';

export function LoginPage() {
  const { signInWithGoogle, error, loading } = useAuth();

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-between px-6 py-12">
      <div className="pt-8">
        <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-sky-400 shadow-sm dark:bg-sky-500/15">
          <Wallet className="h-6 w-6" />
        </div>
        <h1 className="mt-5 text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
          WealthNote
        </h1>
        <p className="mt-2 text-base text-slate-600 dark:text-slate-300">
          免費、無廣告、隱私優先的個人資產與投資績效管理系統
        </p>

        <ul className="mt-8 space-y-4">
          <li className="flex items-start gap-3">
            <span className="mt-0.5 rounded-lg bg-sky-100 p-2 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
              <Wallet className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                10 秒單手快速記帳
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                支援離線快取，斷網也能記帳，恢復連線自動同步
              </p>
            </div>
          </li>
          <li className="flex items-start gap-3">
            <span className="mt-0.5 rounded-lg bg-emerald-100 p-2 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
              <TrendingUp className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                可追溯的投資績效（含 XIRR）
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                所有報酬皆由交易紀錄依平均成本法計算，附公式與報價日期
              </p>
            </div>
          </li>
          <li className="flex items-start gap-3">
            <span className="mt-0.5 rounded-lg bg-amber-100 p-2 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                資料完全屬於自己
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                零廣告、零追蹤，隨時可匯出 JSON/CSV 或一鍵刪除全部資料
              </p>
            </div>
          </li>
        </ul>
      </div>

      <div className="space-y-3 pb-4">
        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={() => void signInWithGoogle()}
          disabled={loading}
          className="flex w-full items-center justify-center gap-3 rounded-2xl bg-slate-900 px-5 py-3.5 text-sm font-semibold text-white shadow-sm transition active:scale-[0.99] disabled:opacity-60 dark:bg-sky-500 dark:text-slate-950"
        >
          <span>使用 Google 帳號登入</span>
        </button>

        <p className="text-center text-xs text-slate-400 dark:text-slate-500">
          僅用於識別個人專屬雲端帳本，不索取額外 Google 權限
        </p>
      </div>
    </main>
  );
}
