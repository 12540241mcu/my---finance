import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  Home,
  MoreHorizontal,
  PieChart,
  Plus,
  ReceiptText,
  TrendingUp,
  WifiOff,
} from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { QuickTransactionSheet } from '@/features/transactions/QuickTransactionSheet';

const NAV_ITEMS = [
  { to: '/', label: '首頁', icon: Home, end: true },
  { to: '/transactions', label: '記帳', icon: ReceiptText, end: false },
  { to: '/assets', label: '資產', icon: PieChart, end: false },
  { to: '/investments', label: '投資', icon: TrendingUp, end: false },
  { to: '/more', label: '更多', icon: MoreHorizontal, end: false },
] as const;

export function AppShell() {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [quickAddOpen, setQuickAddOpen] = useState(false);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* 頂部精簡狀態列 */}
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/90 backdrop-blur dark:border-slate-800/80 dark:bg-slate-950/90">
        <div className="mx-auto flex h-13 max-w-2xl items-center justify-between px-4">
          <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
            WealthNote
          </span>
          {!isOnline && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
              <WifiOff className="h-3.5 w-3.5" />
              離線模式（恢復後同步）
            </span>
          )}
        </div>
      </header>

      {/* 主要內容區（預留底部導覽列與 FAB 空間） */}
      <main className="mx-auto max-w-2xl px-4 pt-4 pb-28">
        <Outlet />
      </main>

      {/* 所有頁面右下角常駐「＋」快速記帳按鈕 */}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-30 mx-auto flex max-w-2xl justify-end px-4">
        <button
          type="button"
          onClick={() => setQuickAddOpen(true)}
          aria-label="快速記帳"
          className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full bg-slate-900 text-white shadow-lg shadow-slate-900/25 transition active:scale-95 dark:bg-sky-500 dark:text-slate-950"
        >
          <Plus className="h-7 w-7" strokeWidth={2.5} />
        </button>
      </div>

      {/* 底部 5 分頁導覽列 */}
      <nav
        aria-label="主導覽列"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-slate-800 dark:bg-slate-950/95"
      >
        <div className="mx-auto grid max-w-2xl grid-cols-5">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  'flex flex-col items-center justify-center gap-0.5 py-2.5 text-[11px] font-medium transition',
                  isActive
                    ? 'text-sky-600 dark:text-sky-400'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200',
                )
              }
            >
              <Icon className="h-5 w-5" />
              <span>{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>

      {/* 全域常駐 10 秒單手快速記帳抽屜 */}
      <QuickTransactionSheet open={quickAddOpen} onOpenChange={setQuickAddOpen} />
    </div>
  );
}
