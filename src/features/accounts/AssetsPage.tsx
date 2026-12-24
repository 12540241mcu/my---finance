import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Archive, ArchiveRestore, Pencil, Plus, Scale } from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { calculateNetWorthSummary } from '@/domain/balance';
import { convertToTwd, formatMinorCurrency } from '@/domain/money';
import { calculateInvestmentMarketValueByAccountTwd } from '@/domain/portfolio';
import { getTodayIsoDate } from '@/lib/date';
import {
  ACCOUNT_TYPE_LABELS,
  ASSET_CLASS_OPTIONS,
  HORIZON_LABELS,
} from '@/features/accounts/accountConstants';
import { AccountFormSheet } from '@/features/accounts/AccountFormSheet';
import { AdjustBalanceSheet } from '@/features/accounts/AdjustBalanceSheet';
import { ManualAssetFormSheet } from '@/features/accounts/ManualAssetFormSheet';
import { NetWorthTrendChart } from '@/features/accounts/NetWorthTrendChart';
import { AllocationSection } from '@/features/allocation/AllocationSection';
import {
  useAccounts,
  useAdjustAccountBalance,
  useAllTransactions,
  useCreateAccount,
  useSetAccountArchived,
  useUpdateAccount,
  type AccountFormInput,
} from '@/services/accounts.service';
import {
  useCreateManualAsset,
  useManualAssets,
  useSetManualAssetArchived,
  useUpdateManualAsset,
  type ManualAssetFormInput,
} from '@/services/assets.service';
import { useFxRates, useMarketPrices } from '@/services/market.service';
import { useAutoDailySnapshot, useSnapshots } from '@/services/snapshots.service';
import { useTrades } from '@/services/trades.service';
import type { Account, ManualAsset } from '@/types/finance';

type AssetsTab = 'accounts' | 'allocation' | 'trend';

const ASSET_CLASS_LABEL_MAP = Object.fromEntries(
  ASSET_CLASS_OPTIONS.map((o) => [o.value, o.label]),
);

export function AssetsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const activeTab: AssetsTab =
    tabParam === 'allocation' || tabParam === 'trend' ? tabParam : 'accounts';

  const setActiveTab = (next: AssetsTab) => {
    setSearchParams(next === 'accounts' ? {} : { tab: next }, { replace: true });
  };

  const {
    data: accounts = [],
    isLoading: accountsLoading,
    error: accountsError,
  } = useAccounts();
  const { data: transactions = [], isLoading: txLoading } = useAllTransactions();
  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const { data: manualAssets = [], isLoading: manualLoading } = useManualAssets();
  const { data: trades = [], isLoading: tradesLoading } = useTrades();
  const { data: fxRates = {}, isLoading: fxLoading } = useFxRates();
  const { data: marketPrices = {}, isLoading: marketLoading } = useMarketPrices();
  const { data: snapshots = [] } = useSnapshots();

  const createAccountMutation = useCreateAccount();
  const updateAccountMutation = useUpdateAccount();
  const archiveAccountMutation = useSetAccountArchived();
  const adjustMutation = useAdjustAccountBalance();

  const createAssetMutation = useCreateManualAsset();
  const updateAssetMutation = useUpdateManualAsset();
  const archiveAssetMutation = useSetManualAssetArchived();

  const [showArchivedAccounts, setShowArchivedAccounts] = useState(false);
  const [accountFormOpen, setAccountFormOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [adjustingAccount, setAdjustingAccount] = useState<Account | null>(null);

  const [manualFormOpen, setManualFormOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<ManualAsset | null>(null);

  const investmentValuations = useMemo(() => {
    try {
      return calculateInvestmentMarketValueByAccountTwd(
        trades,
        marketPrices,
        fxRates,
        todayIso,
      );
    } catch {
      return { marketValueByAccountTwd: {}, oldestMarketPriceDate: null };
    }
  }, [fxRates, marketPrices, todayIso, trades]);

  const netWorth = useMemo(
    () =>
      calculateNetWorthSummary({
        accounts,
        transactions,
        manualAssets,
        fxRates,
        investmentMarketValueByAccountTwd:
          investmentValuations.marketValueByAccountTwd,
      }),
    [accounts, fxRates, investmentValuations.marketValueByAccountTwd, manualAssets, transactions],
  );

  const isDataReady =
    !accountsLoading &&
    !txLoading &&
    !manualLoading &&
    !tradesLoading &&
    !fxLoading &&
    !marketLoading;

  useAutoDailySnapshot(isDataReady, {
    netWorthTwd: netWorth.netWorthTwd,
    totalAssetsTwd: netWorth.totalAssetsTwd,
    totalLiabilitiesTwd: netWorth.totalLiabilitiesTwd,
    byAssetClassTwd: netWorth.byAssetClassTwd,
    fxRateDate: netWorth.oldestFxRateDate,
    marketPriceDate: investmentValuations.oldestMarketPriceDate,
  });

  const balanceByAccountId = useMemo(
    () =>
      new Map(
        netWorth.accountSummaries.map((item) => [item.account.id, item]),
      ),
    [netWorth.accountSummaries],
  );

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived),
    [accounts],
  );
  const archivedAccounts = useMemo(
    () => accounts.filter((a) => a.isArchived),
    [accounts],
  );
  const visibleAccounts = showArchivedAccounts ? archivedAccounts : activeAccounts;

  const activeManualAssets = useMemo(
    () => manualAssets.filter((a) => !a.isArchived),
    [manualAssets],
  );

  const handleSubmitAccount = async (input: AccountFormInput) => {
    if (editingAccount) {
      await updateAccountMutation.mutateAsync({ accountId: editingAccount.id, input });
    } else {
      await createAccountMutation.mutateAsync({ input, sortOrder: accounts.length });
    }
  };

  const handleSubmitManualAsset = async (input: ManualAssetFormInput) => {
    if (editingAsset) {
      await updateAssetMutation.mutateAsync({ assetId: editingAsset.id, input });
    } else {
      await createAssetMutation.mutateAsync(input);
    }
  };

  return (
    <div className="space-y-4">
      {/* F2 總淨資產總覽卡（含外幣匯率換算與日期標示） */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            總淨資產（基準幣別 TWD）
          </p>
          {netWorth.oldestFxRateDate && (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              匯率日期 {netWorth.oldestFxRateDate}
            </span>
          )}
        </div>

        <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums text-slate-900 dark:text-white">
          {formatMinorCurrency(netWorth.netWorthTwd, 'TWD')}
        </p>

        <div className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
          <div>
            <span className="text-slate-500 dark:text-slate-400">資產總額</span>
            <p className="mt-0.5 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {formatMinorCurrency(netWorth.totalAssetsTwd, 'TWD')}
            </p>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400">負債總額</span>
            <p className="mt-0.5 font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {formatMinorCurrency(netWorth.totalLiabilitiesTwd, 'TWD')}
            </p>
          </div>
        </div>

        {netWorth.missingFxCurrencies.length > 0 && (
          <p className="mt-2.5 rounded-xl bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
            尚無 {netWorth.missingFxCurrencies.join('、')} 對應匯率資料（將於排程同步後自動換算為
            TWD）。
          </p>
        )}
      </section>

      {/* 子分頁切換：帳戶 / 配置再平衡 / 走勢與手動資產 */}
      <div className="grid grid-cols-3 rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800">
        {(
          [
            { key: 'accounts', label: `帳戶 (${activeAccounts.length})` },
            { key: 'allocation', label: '配置與再平衡' },
            { key: 'trend', label: '走勢與估值' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={cn(
              'rounded-lg py-1.5 text-xs font-semibold transition',
              activeTab === tab.key
                ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-400',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 分頁 1：F3 帳戶管理 */}
      {activeTab === 'accounts' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setShowArchivedAccounts((v) => !v)}
              className="rounded-full border border-slate-200 px-3 py-1 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300"
            >
              {showArchivedAccounts
                ? `返回使用中 (${activeAccounts.length})`
                : `已封存 (${archivedAccounts.length})`}
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingAccount(null);
                setAccountFormOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white dark:bg-sky-500 dark:text-slate-950"
            >
              <Plus className="h-3.5 w-3.5" />
              新增帳戶
            </button>
          </div>

          {accountsError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
              載入帳戶失敗：{accountsError instanceof Error ? accountsError.message : '未知錯誤'}
            </div>
          )}

          {accountsLoading ? (
            <div className="space-y-2.5">
              {[1, 2].map((n) => (
                <div
                  key={n}
                  className="h-20 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/70"
                />
              ))}
            </div>
          ) : visibleAccounts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
              {showArchivedAccounts ? '目前沒有封存的帳戶' : '尚未建立帳戶'}
            </div>
          ) : (
            <ul className="space-y-2.5">
              {visibleAccounts.map((acc) => {
                const summary = balanceByAccountId.get(acc.id);
                const balanceMinor = summary?.balanceMinor ?? acc.initialBalanceMinor;
                return (
                  <li
                    key={acc.id}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                            {acc.name}
                          </span>
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {ACCOUNT_TYPE_LABELS[acc.type]}
                          </span>
                          <span className="rounded-md bg-sky-50 px-1.5 py-0.5 text-[11px] text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                            {HORIZON_LABELS[acc.horizon]}
                          </span>
                          {!acc.includeInNetWorth && (
                            <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                              不計入淨資產
                            </span>
                          )}
                        </div>
                        {acc.institution && (
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {acc.institution}
                          </p>
                        )}
                      </div>

                      <div className="shrink-0 text-right">
                        <p className="text-base font-bold tabular-nums text-slate-900 dark:text-white">
                          {formatMinorCurrency(balanceMinor, acc.currency)}
                        </p>
                        {acc.currency !== 'TWD' && summary?.fxRateDate && (
                          <p className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                            ≈ {formatMinorCurrency(summary.balanceTwd, 'TWD')}（{summary.fxRateDate}）
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-end gap-1.5 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                      {!acc.isArchived && (
                        <button
                          type="button"
                          onClick={() => setAdjustingAccount(acc)}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-sky-700 hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-sky-950/50"
                        >
                          <Scale className="h-3.5 w-3.5" />
                          餘額調整
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingAccount(acc);
                          setAccountFormOpen(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        編輯
                      </button>
                      <button
                        type="button"
                        disabled={archiveAccountMutation.isPending}
                        onClick={() =>
                          archiveAccountMutation.mutate({
                            accountId: acc.id,
                            isArchived: !acc.isArchived,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        {acc.isArchived ? (
                          <>
                            <ArchiveRestore className="h-3.5 w-3.5" />
                            復原
                          </>
                        ) : (
                          <>
                            <Archive className="h-3.5 w-3.5" />
                            封存
                          </>
                        )}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* 分頁 2：F4 資產配置與再平衡 */}
      {activeTab === 'allocation' && (
        <AllocationSection actualByClassTwd={netWorth.byAssetClassTwd} />
      )}

      {/* 分頁 3：F2 淨值走勢圖 + 無市場報價手動估值資產 */}
      {activeTab === 'trend' && (
        <div className="space-y-4">
          <NetWorthTrendChart snapshots={snapshots} />

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  手動估值資產
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  儲蓄險、不動產、勞退自提等無公開報價資產
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingAsset(null);
                  setManualFormOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white dark:bg-sky-500 dark:text-slate-950"
              >
                <Plus className="h-3.5 w-3.5" />
                新增資產
              </button>
            </div>

            {activeManualAssets.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
                尚無手動估值資產（若有房產、保單現值等可在此新增並計入總淨資產）
              </div>
            ) : (
              <ul className="space-y-2.5">
                {activeManualAssets.map((asset) => {
                  const twdConverted = convertToTwd(
                    asset.valuationMinor,
                    asset.currency,
                    fxRates,
                  );
                  return (
                    <li
                      key={asset.id}
                      className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold text-slate-900 dark:text-white">
                              {asset.name}
                            </span>
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {ASSET_CLASS_LABEL_MAP[asset.assetClass] ?? asset.assetClass}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            估值日期：{asset.valuationDate}
                            {asset.note ? ` · ${asset.note}` : ''}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                            {formatMinorCurrency(asset.valuationMinor, asset.currency)}
                          </p>
                          {asset.currency !== 'TWD' && twdConverted.rateDate && (
                            <p className="text-[11px] tabular-nums text-slate-500">
                              ≈ {formatMinorCurrency(twdConverted.twdMinor, 'TWD')}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="mt-2.5 flex justify-end gap-1.5 border-t border-slate-100 pt-2 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAsset(asset);
                            setManualFormOpen(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          更新估值
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            archiveAssetMutation.mutate({
                              assetId: asset.id,
                              isArchived: true,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <Archive className="h-3.5 w-3.5" />
                          封存
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}

      <AccountFormSheet
        open={accountFormOpen}
        onOpenChange={setAccountFormOpen}
        editingAccount={editingAccount}
        onSubmit={handleSubmitAccount}
        isSubmitting={createAccountMutation.isPending || updateAccountMutation.isPending}
      />

      <AdjustBalanceSheet
        account={adjustingAccount}
        currentBalanceMinor={
          adjustingAccount
            ? (balanceByAccountId.get(adjustingAccount.id)?.balanceMinor ??
                adjustingAccount.initialBalanceMinor)
            : 0
        }
        onClose={() => setAdjustingAccount(null)}
        isSubmitting={adjustMutation.isPending}
        onConfirm={async ({ targetBalanceMinor, date, note }) => {
          if (!adjustingAccount) return;
          const cur =
            balanceByAccountId.get(adjustingAccount.id)?.balanceMinor ??
            adjustingAccount.initialBalanceMinor;
          await adjustMutation.mutateAsync({
            account: adjustingAccount,
            currentBalanceMinor: cur,
            targetBalanceMinor,
            date,
            note,
          });
        }}
      />

      <ManualAssetFormSheet
        open={manualFormOpen}
        onOpenChange={setManualFormOpen}
        editingAsset={editingAsset}
        onSubmit={handleSubmitManualAsset}
        isSubmitting={createAssetMutation.isPending || updateAssetMutation.isPending}
      />
    </div>
  );
}
