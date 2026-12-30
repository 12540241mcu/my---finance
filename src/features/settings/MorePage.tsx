import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ChevronRight,
  Download,
  FileSpreadsheet,
  LogOut,
  Palette,
  Repeat,
  ShieldAlert,
  Tags,
  Trash2,
} from 'lucide-react';
import { ModalSheet } from '@/components/ui/ModalSheet';
import { useAuth } from '@/features/auth/AuthContext';
import { PwaInstallCard } from '@/features/pwa/PwaInstallCard';
import { DemoSeedCard } from '@/features/settings/DemoSeedCard';
import {
  deleteAccountAndAllData,
  exportFullBackupJson,
  exportTradesCsv,
  exportTransactionsCsv,
} from '@/services/privacy.service';
import type { StockColorScheme, ThemeMode } from '@/types/finance';

const THEME_OPTIONS: Array<{ value: ThemeMode; label: string }> = [
  { value: 'system', label: '跟隨系統' },
  { value: 'light', label: '淺色' },
  { value: 'dark', label: '深色' },
];

const STOCK_COLOR_OPTIONS: Array<{
  value: StockColorScheme;
  label: string;
  desc: string;
}> = [
  { value: 'tw', label: '台股習慣', desc: '紅漲綠跌' },
  { value: 'us', label: '國際習慣', desc: '綠漲紅跌' },
];

const DELETE_CONFIRM_PHRASE = 'DELETE';

export function MorePage() {
  const { user, profile, settings, patchSettings, logout } = useAuth();
  const queryClient = useQueryClient();

  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportBusy, setExportBusy] = useState(false);

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const runExport = async (label: string, fn: () => Promise<void>) => {
    setExportBusy(true);
    setExportStatus(null);
    try {
      await fn();
      setExportStatus(`已完成「${label}」下載`);
    } catch (err) {
      setExportStatus(err instanceof Error ? `匯出失敗：${err.message}` : '匯出失敗');
    } finally {
      setExportBusy(false);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (!user || deleteConfirmInput.trim().toUpperCase() !== DELETE_CONFIRM_PHRASE) {
      return;
    }
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await deleteAccountAndAllData(user);
      queryClient.clear();
      setDeleteModalOpen(false);
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : '刪除帳號失敗，請確認已完成 Google 身分重新驗證',
      );
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 帳號資訊 */}
      <section className="flex items-center justify-between rounded-2xl border border-neutral-200 bg-white p-4 shadow-2xs dark:border-neutral-800 dark:bg-[#141414]">
        <div className="min-w-0">
          <p className="truncate text-base font-bold text-neutral-900 dark:text-white">
            {profile?.displayName ?? user?.displayName ?? 'WealthNote 使用者'}
          </p>
          <p className="truncate text-xs text-neutral-500 dark:text-neutral-400">
            {user?.email ?? 'Google 登入'} · 基準幣別 TWD
          </p>
        </div>
        <button
          type="button"
          onClick={() => void logout()}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-neutral-200 px-3 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
        >
          <LogOut className="h-3.5 w-3.5" />
          登出
        </button>
      </section>

      {/* 功能入口 */}
      <section className="divide-y divide-neutral-100 overflow-hidden rounded-2xl border border-neutral-200 bg-white dark:divide-neutral-800 dark:border-neutral-800 dark:bg-[#141414]">
        <Link
          to="/recurring"
          className="flex items-center justify-between px-4 py-3.5 transition hover:bg-neutral-50 dark:hover:bg-neutral-800/60"
        >
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-neutral-100 p-2 text-neutral-900 dark:bg-neutral-800 dark:text-white">
              <Repeat className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-neutral-900 dark:text-white">
                週期性收支管理
              </p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                設定房租、薪資、訂閱等每月／每週固定帳目與自動入帳
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-neutral-400" />
        </Link>

        <Link
          to="/categories"
          className="flex items-center justify-between px-4 py-3.5 transition hover:bg-neutral-50 dark:hover:bg-neutral-800/60"
        >
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-neutral-100 p-2 text-neutral-900 dark:bg-neutral-800 dark:text-white">
              <Tags className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-neutral-900 dark:text-white">
                收支分類管理
              </p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                新增、改名、排序與封存分類
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-neutral-400" />
        </Link>
      </section>

      {/* PWA 安裝至主畫面、離線同步與版本更新 */}
      <PwaInstallCard />

      {/* 評測與示範測試資料（建立於個人獨立帳本） */}
      <DemoSeedCard />

      {/* 外觀與色彩偏好 */}
      <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-[#141414]">
        <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
          <Palette className="h-4 w-4 text-neutral-900 dark:text-white" />
          顯示偏好
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">深淺色主題</p>
          <div className="grid grid-cols-3 gap-2">
            {THEME_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => void patchSettings({ theme: opt.value })}
                className={
                  settings.theme === opt.value
                    ? 'rounded-xl bg-neutral-950 py-2 text-xs font-semibold text-white dark:bg-white dark:text-neutral-950'
                    : 'rounded-xl border border-neutral-200 py-2 text-xs font-medium text-neutral-600 dark:border-neutral-700 dark:text-neutral-300'
                }
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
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
                    ? 'rounded-xl bg-neutral-950 px-3 py-2.5 text-left text-white dark:bg-white dark:text-neutral-950'
                    : 'rounded-xl border border-neutral-200 px-3 py-2.5 text-left text-neutral-700 dark:border-neutral-700 dark:text-neutral-200'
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

      {/* 資料自主權：JSON / CSV 匯出 */}
      <section className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-[#141414]">
        <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
          <Download className="h-4 w-4 text-neutral-900 dark:text-white" />
          資料備份與匯出
        </div>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          你的所有財務資料完全屬於你自己，隨時可無償下載備份（CSV 含 UTF-8 BOM，Excel
          可直接開啟不亂碼）。
        </p>

        <div className="space-y-2">
          <button
            type="button"
            disabled={!user || exportBusy}
            onClick={() =>
              user &&
              void runExport('完整個人備份 JSON', () => exportFullBackupJson(user.uid))
            }
            className="flex w-full items-center justify-between rounded-xl border border-neutral-200 px-3.5 py-2.5 text-left text-xs font-semibold text-neutral-800 transition hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-100 dark:hover:bg-neutral-800"
          >
            <span className="inline-flex items-center gap-2">
              <Download className="h-4 w-4 text-neutral-900 dark:text-white" />
              下載完整備份（JSON）
            </span>
            <span className="text-[11px] font-normal text-neutral-400">全部集合</span>
          </button>

          <button
            type="button"
            disabled={!user || exportBusy}
            onClick={() =>
              user &&
              void runExport('記帳交易 CSV', async () => {
                await exportTransactionsCsv(user.uid);
              })
            }
            className="flex w-full items-center justify-between rounded-xl border border-neutral-200 px-3.5 py-2.5 text-left text-xs font-semibold text-neutral-800 transition hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-100 dark:hover:bg-neutral-800"
          >
            <span className="inline-flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              匯出記帳明細（CSV）
            </span>
            <span className="text-[11px] font-normal text-neutral-400">Excel 相容</span>
          </button>

          <button
            type="button"
            disabled={!user || exportBusy}
            onClick={() =>
              user &&
              void runExport('投資交易 CSV', async () => {
                await exportTradesCsv(user.uid);
              })
            }
            className="flex w-full items-center justify-between rounded-xl border border-neutral-200 px-3.5 py-2.5 text-left text-xs font-semibold text-neutral-800 transition hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-100 dark:hover:bg-neutral-800"
          >
            <span className="inline-flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              匯出投資交易（CSV）
            </span>
            <span className="text-[11px] font-normal text-neutral-400">Excel 相容</span>
          </button>
        </div>

        {exportStatus && (
          <p className="rounded-xl bg-neutral-100 px-3 py-2 text-xs text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
            {exportStatus}
          </p>
        )}
      </section>

      {/* 危險區域：一鍵刪除帳號及所有資料 */}
      <section className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50/40 p-4 dark:border-rose-900/70 dark:bg-rose-950/20">
        <div className="flex items-center gap-2 text-sm font-semibold text-rose-700 dark:text-rose-400">
          <ShieldAlert className="h-4 w-4" />
          帳號與資料刪除
        </div>
        <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
          永久刪除你的 WealthNote 帳號及 Firestore 雲端所有個人資料（帳戶、分類、記帳、預算、週期規則、投資、手動資產、配置目標與淨值快照）。此操作無法復原，建議先下載
          JSON 備份。
        </p>
        <button
          type="button"
          onClick={() => {
            setDeleteConfirmInput('');
            setDeleteError(null);
            setDeleteModalOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-800 dark:bg-[#141414] dark:text-rose-400 dark:hover:bg-rose-950/60"
        >
          <Trash2 className="h-3.5 w-3.5" />
          一鍵刪除帳號及所有資料
        </button>
      </section>

      <ModalSheet
        open={deleteModalOpen}
        onOpenChange={setDeleteModalOpen}
        title="確認永久刪除帳號與全部資料"
        description="系統將先請你重新以 Google 驗證身分，驗證通過後立即永久清除全部資料"
      >
        <div className="space-y-4">
          {deleteError && (
            <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
              {deleteError}
            </div>
          )}

          <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
            此動作將永久刪除你名下所有記帳明細、投資紀錄、資產快照與登入帳號，且<strong>無法復原</strong>。若確定繼續，請於下方輸入{' '}
            <code className="rounded bg-neutral-100 px-1.5 py-0.5 font-bold text-rose-600 dark:bg-neutral-800">
              {DELETE_CONFIRM_PHRASE}
            </code>
            ：
          </p>

          <input
            type="text"
            value={deleteConfirmInput}
            onChange={(e) => setDeleteConfirmInput(e.target.value)}
            placeholder={`請輸入 ${DELETE_CONFIRM_PHRASE}`}
            className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm font-semibold uppercase outline-none focus:border-rose-500 dark:border-neutral-700 dark:bg-neutral-800"
          />

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={deleteBusy}
              onClick={() => setDeleteModalOpen(false)}
              className="flex-1 rounded-xl border border-neutral-200 py-2.5 text-sm font-medium text-neutral-700 dark:border-neutral-700 dark:text-neutral-200"
            >
              取消
            </button>
            <button
              type="button"
              disabled={
                deleteBusy ||
                deleteConfirmInput.trim().toUpperCase() !== DELETE_CONFIRM_PHRASE
              }
              onClick={() => void handleConfirmDeleteAccount()}
              className="flex-1 rounded-xl bg-rose-600 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              {deleteBusy ? '驗證並清除中...' : '確認永久刪除'}
            </button>
          </div>
        </div>
      </ModalSheet>
    </div>
  );
}
