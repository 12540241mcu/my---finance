import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  ChevronDown,
  ChevronUp,
  Lock,
} from 'lucide-react';
import { ModalSheet } from '@/components/ui/ModalSheet';
import { cn } from '@/components/ui/cn';
import { formatMinorCurrency, formatRatePercent } from '@/domain/money';
import { daysBetweenIsoDates } from '@/lib/date';
import type {
  PositionFormulaKey,
  PositionSummary,
} from '@/types/finance';

const FORMULA_TABS: ReadonlyArray<{
  key: PositionFormulaKey;
  label: string;
}> = [
  { key: 'unrealizedPnl', label: '未實現損益' },
  { key: 'realizedPnl', label: '已實現損益' },
  { key: 'cashDividends', label: '股利收入' },
  { key: 'totalReturn', label: '總報酬率' },
  { key: 'xirr', label: '年化 XIRR' },
  { key: 'avgCost', label: '平均成本' },
  { key: 'marketValue', label: '最新市值' },
];

interface PositionBreakdownDrawerProps {
  position: PositionSummary | null;
  initialFocusKey?: PositionFormulaKey;
  onClose: () => void;
}

export function PositionBreakdownDrawer({
  position,
  initialFocusKey = 'unrealizedPnl',
  onClose,
}: PositionBreakdownDrawerProps) {
  const [activeKey, setActiveKey] =
    useState<PositionFormulaKey>(initialFocusKey);
  const [costExpanded, setCostExpanded] = useState(true);
  const [flowsExpanded, setFlowsExpanded] = useState(false);

  useEffect(() => {
    if (!position) return;
    setActiveKey(initialFocusKey);
    setCostExpanded(true);
    setFlowsExpanded(initialFocusKey === 'xirr');
  }, [initialFocusKey, position]);

  if (!position) return null;

  const { costBreakdown } = position;
  const activeFormula = position.formulas[activeKey];
  const fmt = (minor: number, showSign = false) =>
    formatMinorCurrency(minor, position.currency, { showSign });
  const firstFlowDate = position.xirrCashFlows[0]?.date ?? null;

  return (
    <ModalSheet
      open={Boolean(position)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`${position.symbol}${position.symbolName !== position.symbol ? ` ${position.symbolName}` : ''}`}
      description={`績效計算明細與公式展開（平均成本法 · 幣別 ${position.currency}）`}
      className="sm:max-w-xl"
    >
      <div className="space-y-4">
        {/* 報價狀態警示（超過 1 個交易日未更新或無報價） */}
        {position.quoteFreshness === 'stale' && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <p>
              <strong>價格可能過期：</strong>
              最新收盤報價資料日期為{' '}
              <span className="font-semibold tabular-nums">
                {position.priceDate}
              </span>
              ，距離今日已超過 1 個交易日，請待排程同步或檢查證券代號。
            </p>
          </div>
        )}

        {position.quoteFreshness === 'missing' && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <p>
              <strong>尚無市場報價：</strong>
              查詢已自動相容純數字與 <code>.TW</code>／<code>.TWO</code>{' '}
              代號。若為新加入標的或尚未完成初次抓取，請等待台股收盤排程（週一至週五
              15:30），或至 GitHub Actions 手動執行{' '}
              <strong>Update TW Market Prices</strong> 立即同步。
            </p>
          </div>
        )}

        {/* 1. 持股與市場報價摘要卡 */}
        <section className="grid grid-cols-2 gap-2 rounded-2xl border border-neutral-200 bg-neutral-50/70 p-3 text-xs sm:grid-cols-4 dark:border-neutral-800 dark:bg-neutral-900/60">
          <div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              持有股數
            </p>
            <p className="mt-0.5 font-bold tabular-nums text-neutral-950 dark:text-white">
              {Number(position.quantity.toFixed(4)).toLocaleString('zh-TW')} 股
            </p>
          </div>
          <div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              買進均價（含費）
            </p>
            <p className="mt-0.5 font-bold tabular-nums text-neutral-950 dark:text-white">
              {position.quantity > 0 ? position.avgCostPerShare.toFixed(2) : '—'}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              市場收盤報價
            </p>
            <p className="mt-0.5 font-bold tabular-nums text-neutral-950 dark:text-white">
              {position.marketPrice !== null ? position.marketPrice : '尚無報價'}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              報價資料日期
            </p>
            <p
              className={cn(
                'mt-0.5 font-bold tabular-nums',
                position.quoteFreshness === 'stale'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-neutral-950 dark:text-white',
              )}
            >
              {position.priceDate ?? '—'}
            </p>
          </div>
        </section>

        {/* 2. 含手續費與證交稅之成本與費用明細 */}
        <section className="overflow-hidden rounded-2xl border border-neutral-200 dark:border-neutral-800">
          <button
            type="button"
            onClick={() => setCostExpanded((v) => !v)}
            className="flex w-full items-center justify-between bg-neutral-50 px-3.5 py-2.5 text-xs font-bold text-neutral-900 dark:bg-neutral-900/70 dark:text-white"
          >
            <span>
              含手續費與證交稅成本明細（共 {costBreakdown.tradeCount} 筆交易）
            </span>
            {costExpanded ? (
              <ChevronUp className="h-4 w-4 text-neutral-500" />
            ) : (
              <ChevronDown className="h-4 w-4 text-neutral-500" />
            )}
          </button>

          {costExpanded && (
            <dl className="divide-y divide-neutral-100 px-3.5 text-xs dark:divide-neutral-800">
              <div className="flex items-center justify-between py-2">
                <dt className="text-neutral-500 dark:text-neutral-400">
                  累計買進成交價金
                </dt>
                <dd className="font-semibold tabular-nums text-neutral-900 dark:text-white">
                  {fmt(costBreakdown.buyGrossMinor)}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2">
                <dt className="text-neutral-500 dark:text-neutral-400">
                  買進手續費 ／ 買進稅費
                </dt>
                <dd className="font-semibold tabular-nums text-neutral-900 dark:text-white">
                  {fmt(costBreakdown.buyFeeMinor)} ／{' '}
                  {fmt(costBreakdown.buyTaxMinor)}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2">
                <dt className="font-medium text-neutral-700 dark:text-neutral-200">
                  累計投入總成本（含稅費）
                </dt>
                <dd className="font-bold tabular-nums text-neutral-950 dark:text-white">
                  {fmt(costBreakdown.totalBuyCostMinor)}
                </dd>
              </div>

              {costBreakdown.soldCostBasisMinor > 0 && (
                <>
                  <div className="flex items-center justify-between py-2">
                    <dt className="text-neutral-500 dark:text-neutral-400">
                      已賣出結轉成本（扣減持有成本）
                    </dt>
                    <dd className="font-semibold tabular-nums text-neutral-700 dark:text-neutral-300">
                      -{fmt(costBreakdown.soldCostBasisMinor)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <dt className="text-neutral-500 dark:text-neutral-400">
                      賣出手續費 ／ 證交稅
                    </dt>
                    <dd className="font-semibold tabular-nums text-neutral-900 dark:text-white">
                      {fmt(costBreakdown.sellFeeMinor)} ／{' '}
                      {fmt(costBreakdown.sellTaxMinor)}
                    </dd>
                  </div>
                </>
              )}

              {costBreakdown.dividendGrossMinor > 0 && (
                <div className="flex items-center justify-between py-2">
                  <dt className="text-neutral-500 dark:text-neutral-400">
                    股利稅前總額 ／ 匯費與稅費
                  </dt>
                  <dd className="font-semibold tabular-nums text-neutral-900 dark:text-white">
                    {fmt(costBreakdown.dividendGrossMinor)} ／{' '}
                    {fmt(
                      costBreakdown.dividendFeeMinor +
                        costBreakdown.dividendTaxMinor,
                    )}
                  </dd>
                </div>
              )}

              <div className="flex items-center justify-between py-2.5">
                <dt className="font-semibold text-neutral-900 dark:text-white">
                  目前持有部位總成本
                </dt>
                <dd className="font-bold tabular-nums text-neutral-950 dark:text-white">
                  {fmt(position.totalCostMinor)}
                </dd>
              </div>
            </dl>
          )}
        </section>

        {/* 3. 公式展開區（點選任一指標切換數學公式與代入數值） */}
        <section className="space-y-3 rounded-2xl border border-neutral-200 p-3.5 dark:border-neutral-800">
          <div className="flex items-center gap-1.5 text-xs font-bold text-neutral-950 dark:text-white">
            <Calculator className="h-4 w-4" />
            公式展開區（點擊指標切換）
          </div>

          <div className="flex flex-wrap gap-1.5">
            {FORMULA_TABS.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveKey(item.key)}
                className={cn(
                  'rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition',
                  activeKey === item.key
                    ? 'bg-neutral-950 text-white dark:bg-white dark:text-neutral-950'
                    : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* 數學公式 + 代入數值算式 */}
          <div className="space-y-2.5 rounded-xl bg-neutral-100/90 p-3 dark:bg-neutral-800/80">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                數學公式 · {activeFormula.title}
              </p>
              <p className="mt-1 font-mono text-xs font-semibold leading-relaxed text-neutral-950 dark:text-white">
                {activeFormula.formula}
              </p>
            </div>

            {activeFormula.substituted && (
              <div className="border-t border-neutral-200/80 pt-2 dark:border-neutral-700">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                  代入目前數值
                </p>
                <p className="mt-1 font-mono text-xs leading-relaxed tabular-nums text-neutral-800 dark:text-neutral-100">
                  {activeFormula.substituted}
                </p>
              </div>
            )}
          </div>

          {/* 參數清單 */}
          <dl className="divide-y divide-neutral-100 rounded-xl border border-neutral-200/80 text-xs dark:divide-neutral-800 dark:border-neutral-800">
            {activeFormula.inputs.map((row) => (
              <div
                key={row.label}
                className="flex items-center justify-between gap-2 px-3 py-2"
              >
                <dt className="text-neutral-500 dark:text-neutral-400">
                  {row.label}
                </dt>
                <dd className="font-semibold tabular-nums text-neutral-900 dark:text-white">
                  {row.value}
                </dd>
              </div>
            ))}
            <div className="flex items-center justify-between gap-2 px-3 py-2">
              <dt className="text-neutral-500 dark:text-neutral-400">
                資料基準日／報價來源
              </dt>
              <dd className="font-semibold tabular-nums text-neutral-900 dark:text-white">
                {activeFormula.asOfDate ?? '尚無報價日期'}
                {position.marketSource ? `（${position.marketSource}）` : ''}
              </dd>
            </div>
          </dl>

          {/* 已實現損益：逐筆賣出結算明細 */}
          {activeKey === 'realizedPnl' && position.realizedEvents.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-300">
                逐筆賣出結算明細（含手續費與證交稅）
              </p>
              <ul className="divide-y divide-neutral-100 rounded-xl border border-neutral-200/80 text-[11px] dark:divide-neutral-800 dark:border-neutral-800">
                {position.realizedEvents.map((ev) => (
                  <li
                    key={ev.tradeId}
                    className="space-y-1 px-3 py-2.5 tabular-nums"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-neutral-900 dark:text-white">
                        {ev.tradeDate} · 賣出{' '}
                        {Number(ev.quantitySold.toFixed(4)).toLocaleString('zh-TW')}{' '}
                        股
                      </span>
                      <span
                        className={cn(
                          'font-bold',
                          ev.realizedPnlMinor >= 0 ? 'text-gain' : 'text-loss',
                        )}
                      >
                        {fmt(ev.realizedPnlMinor, true)}
                      </span>
                    </div>
                    <p className="text-neutral-500 dark:text-neutral-400">
                      價金 {fmt(ev.grossAmountMinor)} − 費{' '}
                      {fmt(ev.feeMinor)} − 稅 {fmt(ev.taxMinor)} = 淨收{' '}
                      {fmt(ev.proceedsNetMinor)}；成本基準{' '}
                      {fmt(ev.costBasisMinor)}（均價{' '}
                      {ev.avgCostPerShareAtSale.toFixed(2)}）
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* XIRR：折現現金流明細 */}
          {activeKey === 'xirr' && position.xirrCashFlows.length > 0 && (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => setFlowsExpanded((v) => !v)}
                className="flex w-full items-center justify-between rounded-xl bg-neutral-50 px-3 py-2 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-100 dark:bg-neutral-800/60 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                <span>
                  檢視 XIRR 現金流折現序列（共 {position.xirrCashFlows.length}{' '}
                  筆 · 結果 {formatRatePercent(position.xirr)}）
                </span>
                {flowsExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>

              {flowsExpanded && (
                <ul className="max-h-48 divide-y divide-neutral-100 overflow-y-auto rounded-xl border border-neutral-200/80 text-[11px] dark:divide-neutral-800 dark:border-neutral-800">
                  {position.xirrCashFlows.map((cf, idx) => {
                    const days = firstFlowDate
                      ? daysBetweenIsoDates(firstFlowDate, cf.date)
                      : 0;
                    return (
                      <li
                        key={`${cf.date}-${idx}`}
                        className="flex items-center justify-between gap-2 px-3 py-2 tabular-nums"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-neutral-900 dark:text-white">
                            {cf.date}
                          </span>
                          <span className="ml-1.5 text-neutral-500 dark:text-neutral-400">
                            {cf.label ?? '現金流'}（第 {days} 天）
                          </span>
                        </div>
                        <span
                          className={cn(
                            'shrink-0 font-bold',
                            cf.amountMinor >= 0 ? 'text-gain' : 'text-loss',
                          )}
                        >
                          {fmt(cf.amountMinor, true)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </section>

        {/* 不可手動修改報酬率宣告 */}
        <p className="flex items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          所有成本、損益與年化報酬率皆依交易紀錄即時演算，100% 可追溯，系統不提供手動覆寫報酬率。
        </p>
      </div>
    </ModalSheet>
  );
}
