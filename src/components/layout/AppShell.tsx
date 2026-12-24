import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  Home,
  MoreHorizontal,
  PieChart,
  Plus,
  ReceiptText,
  TrendingUp,
} from 'lucide-react';
import { cn } from '@/components/ui/cn';
import {
  HeaderSyncStatus,
  PwaUpdateBanner,
} from '@/features/pwa/PwaStatusBar';
import { QuickTransactionSheet } from '@/features/transactions/QuickTransactionSheet';

const NAV_ITEMS = [
  { to: '/', label: '首頁', icon: Home, end: true },
  { to: '/transactions', label: '記帳', icon: ReceiptText, end: false },
  { to: '/assets', label: '資產', icon: PieChart, end: false },
  { to: '/investments', label: '投資', icon: TrendingUp, end: false },
  { to: '/more', label: '更多', icon: MoreHorizontal, end: false },
] as const;

export function AppShell() {
  const [quickAddOpen, setQuickAddOpen] = useState(false);

  return (
    <div className="min-h-screen text-neutral-950 dark:text-neutral-100">
      {/* 頂部極簡黑白毛玻璃狀態列 */}
      <header className="sticky top-0 z-20 border-b border-neutral-200/75 bg-white/85 pt-[env(safe-area-inset-top)] backdrop-blur-md dark:border-neutral-800/80 dark:bg-[#0a0a0a]/85">
        <div className="mx-auto flex h-14 max-w-2xl items-center justify-between gap-2 px-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-neutral-950 text-xs font-black tracking-tighter text-white dark:bg-white dark:text-neutral-950">
              W
            </span>
            <span className="text-[15px] font-bold tracking-tight text-neutral-950 dark:text-white">
              WealthNote
            </span>
          </div>

          <HeaderSyncStatus />
        </div>
      </header>

      {/* 主要內容區 */}
      <main className="mx-auto max-w-2xl px-4 pt-4 pb-28">
        <PwaUpdateBanner />
        <Outlet />
      </main>

      {/* 所有頁面右下角常駐「＋」快速記帳按鈕 */}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-30 mx-auto flex max-w-2xl justify-end px-4">
        <button
          type="button"
          onClick={() => setQuickAddOpen(true)}
          aria-label="快速記帳"
          className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full bg-neutral-950 text-white shadow-[0_10px_25px_-5px_rgba(0,0,0,0.45)] ring-4 ring-[#fafafa]/90 transition hover:bg-neutral-800 active:scale-95 dark:bg-white dark:text-neutral-950 dark:ring-[#0a0a0a]/90 dark:hover:bg-neutral-200"
        >
          <Plus className="h-6 w-6" strokeWidth={2.5} />
        </button>
      </div>

      {/* 底部 5 分頁導覽列 */}
      <nav
        aria-label="主導覽列"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-neutral-200/80 bg-white/92 pb-[env(safe-area-inset-bottom)] backdrop-blur-md dark:border-neutral-800/80 dark:bg-[#0a0a0a]/92"
      >
        <div className="mx-auto grid max-w-2xl grid-cols-5">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  'relative flex flex-col items-center justify-center gap-0.5 py-2.5 text-[11px] transition',
                  isActive
                    ? 'font-bold text-neutral-950 dark:text-white'
                    : 'font-medium text-neutral-400 hover:text-neutral-700 dark:text-neutral-500 dark:hover:text-neutral-300',
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span className="absolute top-0 h-0.5 w-8 rounded-full bg-neutral-950 dark:bg-white" />
                  )}
                  <Icon className="h-5 w-5" strokeWidth={isActive ? 2.25 : 1.75} />
                  <span>{label}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>

      {/* 全域常駐 10 秒單手快速記帳抽屜 */}
      <QuickTransactionSheet open={quickAddOpen} onOpenChange={setQuickAddOpen} />
    </div>
  );
}
