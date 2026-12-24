import { useMemo, useState } from 'react';
import { AlertTriangle, Info, Plus } from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { formatMinorCurrency, formatRatePercent } from '@/domain/money';
import { calculatePortfolioMetrics } from '@/domain/portfolio';
import { FormulaModalSheet } from '@/features/investments/FormulaModalSheet';
import { TradeFormSheet } from '@/features/investments/TradeFormSheet';
import { getTodayIsoDate } from '@/lib/date';
import { useFxRates, useMarketPrices } from '@/services/market.service';
import { useTrades } from '@/services/trades.service';
import type {
  FormulaBreakdown,
  QuoteFreshnessStatus,
  Trade,
  TradeType,
} from '@/types/finance';

const TRADE_TYPE_BADGE: Record<TradeType, string> = {
  buy: '買進',
  sell: '賣出',
  cashDividend: '現金股利',
  stockDividend: '配股',
  split: '分割',
};

export function InvestmentsPage() {
  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const { data: trades = [], isLoading, error } = useTrades();
  const { data: marketPrices = {} } = useMarketPrices();
  const { data: fxRates = {} } = useFxRates();

  const [tab, setTab] = useState<'positions' | 'trades'>('positions');
  const [symbolFilter, setSymbolFilter] = useState('');
  const [tradeSheetOpen, setTradeSheetOpen] = useState(false);
  const [editingTrade, setEditingTrade] = useState<Trade | null>(null);
  const [activeFormula, setActiveFormula] = useState<{
    formula: FormulaBreakdown;
    freshness?: QuoteFreshnessStatus;
  } | null>(null);

  const portfolioResult = useMemo(() => {
    try {
      return {
        metrics: calculatePortfolioMetrics(trades, marketPrices, fxRates, todayIso),
        calcError: null as string | null,
      };
    } catch (err) {
      return {
        metrics: null,
        calcError: err instanceof Error ? err.message : '計算投資績效時發生錯誤',
      };
    }
  }, [fxRates, marketPrices, todayIso, trades]);

  const metrics = portfolioResult.metrics;

  const symbols = useMemo(
    () => Array.from(new Set(trades.map((t) => t.symbol))).sort(),
    [trades],
  );

  const filteredTrades = useMemo(
    () =>
      symbolFilter ? trades.filter((t) => t.symbol === symbolFilter) : trades,
    [symbolFilter, trades],
  );

  const openPortfolioFormula = (kind: 'totalReturn' | 'xirr') => {
    if (!metrics) return;
    if (kind === 'totalReturn') {
      setActiveFormula({
        formula: {
          title: '投資組合總報酬（TWD）',
          formula: '未實現損益 + 已實現損益 + 累計淨現金股利',
          inputs: [
            {
              label: '投資總市值',
              value: formatMinorCurrency(metrics.totalMarketValueTwd, 'TWD'),
            },
            {
              label: '目前持股總成本',
              value: formatMinorCurrency(metrics.totalCostTwd, 'TWD'),
            },
            {
              label: '未實現損益',
              value: formatMinorCurrency(metrics.unrealizedPnlTwd, 'TWD', {
                showSign: true,
              }),
            },
            {
              label: '已實現損益',
              value: formatMinorCurrency(metrics.realizedPnlTwd, 'TWD', {
                showSign: true,
              }),
            },
            {
              label: '累計股利收入',
              value: formatMinorCurrency(metrics.cashDividendsTwd, 'TWD', {
                showSign: true,
              }),
            },
            {
              label: '總報酬率',
              value: formatRatePercent(metrics.totalReturnRate),
            },
          ],
          asOfDate: metrics.asOfDate,
        },
      });
    } else {
      setActiveFormula({
        formula: {
          title: '投資組合年化報酬率（XIRR）',
          formula: '依所有投資現金流（TWD）與期末總市值求解資金加權年化報酬率',
          inputs: [
            { label: '估算基準日', value: metrics.asOfDate },
            {
              label: '期末總市值',
              value: formatMinorCurrency(metrics.totalMarketValueTwd, 'TWD'),
            },
            { label: '組合 XIRR', value: formatRatePercent(metrics.xirr) },
          ],
          asOfDate: metrics.asOfDate,
        },
      });
    }
  };

  return (
    <div className="space-y-4">
      {/* 標題與新增交易按鈕 */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-base font-bold text-slate-900 dark:text-white">
            投資績效（平均成本法）
          </h1>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            點擊任一數字可展開計算公式與報價日期
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingTrade(null);
            setTradeSheetOpen(true);
          }}
          className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white dark:bg-sky-500 dark:text-slate-950"
        >
          <Plus className="h-3.5 w-3.5" />
          新增交易
        </button>
      </div>

      {/* 組合總覽卡片 */}
      {metrics && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                持股總市值（TWD）
              </p>
              <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums text-slate-900 dark:text-white">
                {formatMinorCurrency(metrics.totalMarketValueTwd, 'TWD')}
              </p>
            </div>

            <button
              type="button"
              onClick={() => openPortfolioFormula('xirr')}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-right transition hover:border-sky-400 dark:border-slate-700 dark:bg-slate-800"
            >
              <span className="flex items-center justify-end gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                年化 XIRR <Info className="h-3 w-3" />
              </span>
              <span
                className={cn(
                  'mt-0.5 block text-sm font-bold tabular-nums',
                  metrics.xirr === null
                    ? 'text-slate-400'
                    : metrics.xirr >= 0
                      ? 'text-gain'
                      : 'text-loss',
                )}
              >
                {formatRatePercent(metrics.xirr)}
              </span>
            </button>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
            <button
              type="button"
              onClick={() => openPortfolioFormula('totalReturn')}
              className="rounded-xl p-1.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60"
            >
              <p className="text-[11px] text-slate-500 dark:text-slate-400">未實現損益</p>
              <p
                className={cn(
                  'mt-0.5 font-bold tabular-nums',
                  metrics.unrealizedPnlTwd >= 0 ? 'text-gain' : 'text-loss',
                )}
              >
                {formatMinorCurrency(metrics.unrealizedPnlTwd, 'TWD', { showSign: true })}
              </p>
            </button>

            <button
              type="button"
              onClick={() => openPortfolioFormula('totalReturn')}
              className="rounded-xl p-1.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60"
            >
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                已實現＋股利
              </p>
              <p
                className={cn(
                  'mt-0.5 font-bold tabular-nums',
                  metrics.realizedPnlTwd + metrics.cashDividendsTwd >= 0
                    ? 'text-gain'
                    : 'text-loss',
                )}
              >
                {formatMinorCurrency(
                  metrics.realizedPnlTwd + metrics.cashDividendsTwd,
                  'TWD',
                  { showSign: true },
                )}
              </p>
            </button>

            <button
              type="button"
              onClick={() => openPortfolioFormula('totalReturn')}
              className="rounded-xl p-1.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60"
            >
              <p className="text-[11px] text-slate-500 dark:text-slate-400">總報酬率</p>
              <p
                className={cn(
                  'mt-0.5 font-bold tabular-nums',
                  (metrics.totalReturnRate ?? 0) >= 0 ? 'text-gain' : 'text-loss',
                )}
              >
                {formatRatePercent(metrics.totalReturnRate)}
              </p>
            </button>
          </div>
        </section>
      )}

      {metrics?.hasStaleQuotes && (
        <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            部分持股尚無報價或超過 1 個交易日未更新（價格可能過期），請確認 GitHub Actions
            收盤價排程已設定並執行。
          </span>
        </div>
      )}

      {(error || portfolioResult.calcError) && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {portfolioResult.calcError ??
            (error instanceof Error ? error.message : '讀取投資紀錄失敗')}
        </div>
      )}

      {/* 分頁切換：持股績效 / 交易紀錄 */}
      <div className="grid grid-cols-2 rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800">
        <button
          type="button"
          onClick={() => setTab('positions')}
          className={cn(
            'rounded-lg py-1.5 text-xs font-semibold transition',
            tab === 'positions'
              ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
              : 'text-slate-600 dark:text-slate-400',
          )}
        >
          持股績效（{metrics?.positions.length ?? 0}）
        </button>
        <button
          type="button"
          onClick={() => setTab('trades')}
          className={cn(
            'rounded-lg py-1.5 text-xs font-semibold transition',
            tab === 'trades'
              ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
              : 'text-slate-600 dark:text-slate-400',
          )}
        >
          交易紀錄（{trades.length}）
        </button>
      </div>

      {isLoading ? (
        <div className="space-y-2.5">
          {[1, 2].map((n) => (
            <div
              key={n}
              className="h-28 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/70"
            />
          ))}
        </div>
      ) : tab === 'positions' ? (
        !metrics || metrics.positions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
            尚未記錄任何股票或 ETF 交易，點擊右上角「新增交易」開始追蹤真實績效。
          </div>
        ) : (
          <ul className="space-y-3">
            {metrics.positions.map((pos) => (
              <li
                key={pos.symbol}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        {pos.symbol}
                      </span>
                      {pos.symbolName !== pos.symbol && (
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {pos.symbolName}
                        </span>
                      )}
                      {pos.quantity === 0 && (
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          已清倉
                        </span>
                      )}
                      {pos.quoteFreshness === 'stale' && (
                        <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                          價格可能過期
                        </span>
                      )}
                      {pos.quoteFreshness === 'missing' && (
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          尚無報價
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      持股 {Number(pos.quantity.toFixed(4)).toLocaleString('zh-TW')} 股 · 均價{' '}
                      <button
                        type="button"
                        onClick={() =>
                          setActiveFormula({
                            formula: pos.formulas.avgCost,
                            freshness: pos.quoteFreshness,
                          })
                        }
                        className="font-semibold underline decoration-dotted"
                      >
                        {pos.avgCostPerShare.toFixed(2)}
                      </button>
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setActiveFormula({
                        formula: pos.formulas.marketValue,
                        freshness: pos.quoteFreshness,
                      })
                    }
                    className="shrink-0 text-right"
                  >
                    <p className="text-base font-bold tabular-nums text-slate-900 underline decoration-dotted dark:text-white">
                      {pos.marketValueMinor !== null
                        ? formatMinorCurrency(pos.marketValueMinor, pos.currency)
                        : '—'}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      {pos.priceDate
                        ? `報價日 ${pos.priceDate} (${pos.marketPrice})`
                        : '點擊檢視說明'}
                    </p>
                  </button>
                </div>

                {/* 可點擊展開公式的 4 項核心指標 */}
                <div className="mt-3 grid grid-cols-4 gap-1.5 border-t border-slate-100 pt-3 text-center text-[11px] dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() =>
                      setActiveFormula({
                        formula: pos.formulas.unrealizedPnl,
                        freshness: pos.quoteFreshness,
                      })
                    }
                    className="rounded-xl bg-slate-50 px-1.5 py-2 transition hover:bg-sky-50 dark:bg-slate-800/60 dark:hover:bg-sky-950/40"
                  >
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">未實現</p>
                    <p
                      className={cn(
                        'mt-0.5 font-bold tabular-nums',
                        pos.unrealizedPnlMinor === null
                          ? 'text-slate-400'
                          : pos.unrealizedPnlMinor >= 0
                            ? 'text-gain'
                            : 'text-loss',
                      )}
                    >
                      {pos.unrealizedPnlMinor !== null
                        ? formatMinorCurrency(pos.unrealizedPnlMinor, pos.currency, {
                            showSign: true,
                            showCurrencySymbol: false,
                          })
                        : '—'}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setActiveFormula({
                        formula: pos.formulas.totalReturn,
                        freshness: pos.quoteFreshness,
                      })
                    }
                    className="rounded-xl bg-slate-50 px-1.5 py-2 transition hover:bg-sky-50 dark:bg-slate-800/60 dark:hover:bg-sky-950/40"
                  >
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">累計股利</p>
                    <p className="text-gain mt-0.5 font-bold tabular-nums">
                      {formatMinorCurrency(pos.cashDividendsMinor, pos.currency, {
                        showSign: pos.cashDividendsMinor > 0,
                        showCurrencySymbol: false,
                      })}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setActiveFormula({
                        formula: pos.formulas.totalReturn,
                        freshness: pos.quoteFreshness,
                      })
                    }
                    className="rounded-xl bg-slate-50 px-1.5 py-2 transition hover:bg-sky-50 dark:bg-slate-800/60 dark:hover:bg-sky-950/40"
                  >
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">總報酬率</p>
                    <p
                      className={cn(
                        'mt-0.5 font-bold tabular-nums',
                        pos.totalReturnRate === null
                          ? 'text-slate-400'
                          : pos.totalReturnRate >= 0
                            ? 'text-gain'
                            : 'text-loss',
                      )}
                    >
                      {formatRatePercent(pos.totalReturnRate, 1)}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setActiveFormula({
                        formula: pos.formulas.xirr,
                        freshness: pos.quoteFreshness,
                      })
                    }
                    className="rounded-xl bg-slate-50 px-1.5 py-2 transition hover:bg-sky-50 dark:bg-slate-800/60 dark:hover:bg-sky-950/40"
                  >
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">XIRR</p>
                    <p
                      className={cn(
                        'mt-0.5 font-bold tabular-nums',
                        pos.xirr === null
                          ? 'text-slate-400'
                          : pos.xirr >= 0
                            ? 'text-gain'
                            : 'text-loss',
                      )}
                    >
                      {formatRatePercent(pos.xirr, 1)}
                    </p>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )
      ) : (
        <div className="space-y-3">
          {symbols.length > 0 && (
            <select
              value={symbolFilter}
              onChange={(e) => setSymbolFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium outline-none dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="">全部標的（{trades.length} 筆）</option>
              {symbols.map((sym) => (
                <option key={sym} value={sym}>
                  {sym}
                </option>
              ))}
            </select>
          )}

          {filteredTrades.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
              尚無交易紀錄
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
              {filteredTrades.map((trade) => {
                let detail = '';
                if (trade.type === 'buy' || trade.type === 'sell') {
                  detail = `${trade.quantity.toLocaleString('zh-TW')} 股 @ ${trade.unitPrice}`;
                } else if (trade.type === 'stockDividend') {
                  detail = `配發 ${trade.quantity.toLocaleString('zh-TW')} 股`;
                } else if (trade.type === 'split') {
                  detail = `分割比例 ×${trade.splitRatio}`;
                } else {
                  detail = '現金股利';
                }

                return (
                  <li key={trade.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTrade(trade);
                        setTradeSheetOpen(true);
                      }}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                            {TRADE_TYPE_BADGE[trade.type]}
                          </span>
                          <span className="text-sm font-bold text-slate-900 dark:text-white">
                            {trade.symbol}
                          </span>
                          {trade.symbolName && (
                            <span className="truncate text-xs text-slate-500">
                              {trade.symbolName}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {trade.tradeDate} · {detail}
                        </p>
                      </div>

                      <span className="shrink-0 text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                        {formatMinorCurrency(trade.netCashflowMinor, trade.currency, {
                          showSign: true,
                        })}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <TradeFormSheet
        open={tradeSheetOpen}
        onOpenChange={setTradeSheetOpen}
        editingTrade={editingTrade}
      />

      <FormulaModalSheet
        formula={activeFormula?.formula ?? null}
        quoteFreshness={activeFormula?.freshness}
        onClose={() => setActiveFormula(null)}
      />
    </div>
  );
}
