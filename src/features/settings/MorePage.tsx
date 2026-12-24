import { Link } from 'react-router-dom';
import { ChevronRight, LogOut, Palette, Tags } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import type { StockColorScheme, ThemeMode } from '@/types/finance';

const THEME_OPTIONS: Array<{ value: ThemeMode; label: string }> = [
  { value: 'system', label: '跟隨系統' },
  { value: 'light', label: '淺色' },
  { value: 'dark', label: '深色' },
];

const STOCK_COLOR_OPTIONS: Array<{ value: StockColorScheme; label: string; desc: string }> = [
  { value: 'tw', label: '台股習慣', desc: '紅漲綠跌' },
  { value: 'us', label: '國際習慣', desc: '綠漲紅跌' },
];

export function MorePage() {
  const { user, profile, settings, patchSettings, logout } = useAuth();

  return (
    <div className="space-y-4">
      {/* 帳號資訊 */}
      <section className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="min-w-0">
          <p className="truncate text-base font-bold text-slate-900 dark:text-white">
            {profile?.displayName ?? user?.displayName ?? 'WealthNote 使用者'}
          </p>
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
            {user?.email ?? 'Google 登入'} · 基準幣別 TWD
          </p>
        </div>
        <button
          type="button"
          onClick={() => void logout()}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <LogOut className="h-3.5 w-3.5" />
          登出
        </button>
      </section>

      {/* 功能入口 */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <Link
          to="/categories"
          className="flex items-center justify-between px-4 py-3.5 transition hover:bg-slate-50 dark:hover:bg-slate-800/60"
        >
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-sky-50 p-2 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
              <Tags className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                收支分類管理
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                新增、改名、排序與封存分類
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-slate-400" />
        </Link>
      </section>

      {/* 外觀與色彩偏好 */}
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <Palette className="h-4 w-4 text-sky-600 dark:text-sky-400" />
          顯示偏好
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">深淺色主題</p>
          <div className="grid grid-cols-3 gap-2">
            {THEME_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => void patchSettings({ theme: opt.value })}
                className={
                  settings.theme === opt.value
                    ? 'rounded-xl bg-slate-900 py-2 text-xs font-semibold text-white dark:bg-sky-500 dark:text-slate-950'
                    : 'rounded-xl border border-slate-200 py-2 text-xs font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300'
                }
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            漲跌與損益配色
          </p>
          <div className="grid grid-cols-2 gap-2">
            {STOCK_COLOR_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => void patchSettings({ stockColorScheme: opt.value })}
                className={
                  settings.stockColorScheme === opt.value
                    ? 'rounded-xl bg-slate-900 px-3 py-2.5 text-left text-white dark:bg-sky-500 dark:text-slate-950'
                    : 'rounded-xl border border-slate-200 px-3 py-2.5 text-left text-slate-700 dark:border-slate-700 dark:text-slate-200'
                }
              >
                <p className="text-xs font-semibold">{opt.label}</p>
                <p className="text-[11px] opacity-80">{opt.desc}</p>
              </button>
            ))}
          </div>
          <p className="text-xs">
            預覽：
            <span className="text-gain font-semibold">+12.34%（獲利）</span>
            {' · '}
            <span className="text-loss font-semibold">-3.21%（虧損）</span>
          </p>
        </div>
      </section>

      <section className="rounded-2xl border border-dashed border-slate-300 p-4 text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
        資料自主權功能（JSON / CSV 完整匯出、一鍵刪除帳號與全部雲端資料）將於後續 Sprint 實作。
      </section>
    </div>
  );
}
