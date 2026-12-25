import { useMemo, useState } from 'react';
import { AlertTriangle, ChevronRight, Info, Plus } from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { formatMinorCurrency, formatRatePercent } from '@/domain/money';
import { calculatePortfolioMetrics } from '@/domain/portfolio';
import { FormulaModalSheet } from '@/features/investments/FormulaModalSheet';
import { PositionBreakdownDrawer } from '@/features/investments/PositionBreakdownDrawer';
import { TradeFormSheet } from '@/features/investments/TradeFormSheet';
import { getTodayIsoDate } from '@/lib/date';
import { useFxRates, useMarketPrices } from '@/services/market.service';
import { useTrades } from '@/services/trades.service';
import type {
  FormulaBreakdown,
  PositionFormulaKey,
  PositionSummary,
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

  // 組合層級公式彈窗
  const [activeFormula, setActiveFormula] = useState<{
    formula: FormulaBreakdown;
    freshness?: QuoteFreshnessStatus;
  } | null>(null);

  // 單一標的完整績效明細與公式抽屜
  const [selectedPosition, setSelectedPosition] = useState<{
    symbol: string;
    focusKey: PositionFormulaKey;
  } | null>(null);

  const portfolioResult = useMemo(() => {
    try {
      return {
        metrics: calculatePortfolioMetrics(
          trades,
          marketPrices,
          fxRates,
          todayIso,
        ),
        calcError: null as string | null,
      };
    } catch (err) {
      return {
        metrics: null,
        calcError:
          err instanceof Error ? err.message : '計算投資績效時發生錯誤',
      };
    }
  }, [fxRates, marketPrices, todayIso, trades]);

  const metrics = portfolioResult.metrics;

  const missingQuotePositions = useMemo(
    () =>
      metrics?.positions.filter(
        (p) => p.quantity > 0 && p.quoteFreshness === 'missing',
      ) ?? [],
    [metrics],
  );

  const staleQuotePositions = useMemo(
    () =>
      metrics?.positions.filter(
        (p) => p.quantity > 0 && p.quoteFreshness === 'stale',
      ) ?? [],
    [metrics],
  );

  const activePositionDetail: PositionSummary | null = useMemo(() => {
    if (!selectedPosition || !metrics) return null;
    return (
      metrics.positions.find((p) => p.symbol === selectedPosition.symbol) ??
      null
    );
  }, [metrics, selectedPosition]);

  const symbols = useMemo(
    () => Array.from(new Set(trades.map((t) => t.symbol))).sort(),
    [trades],
  );

  const filteredTrades = useMemo(
    () =>
      symbolFilter ? trades.filter((t) => t.symbol === symbolFilter) : trades,
    [symbolFilter, trades],
  );

  const openPositionBreakdown = (
    symbol: string,
    focusKey: PositionFormulaKey = 'unrealizedPnl',
  ) => {
    setSelectedPosition({ symbol, focusKey });
  };

  const openPortfolioFormula = (kind: 'totalReturn' | 'xirr') => {
    if (!metrics) return;
    if (kind === 'totalReturn') {
      const unrealizedStr = formatMinorCurrency(metrics.unrealizedPnlTwd, 'TWD', {
        showSign: true,
      });
      const realizedStr = formatMinorCurrency(metrics.realizedPnlTwd, 'TWD', {
        showSign: true,
      });
      const divStr = formatMinorCurrency(metrics.cashDividendsTwd, 'TWD', {
        showSign: true,
      });
      const totalStr = formatMinorCurrency(metrics.totalReturnTwd, 'TWD', {
        showSign: true,
      });

      setActiveFormula({
        formula: {
          title: '投資組合總報酬（TWD）',
          formula: '總報酬 = 未實現損益 + 已實現損益 + 累計淨現金股利',
          substituted: `${unrealizedStr} + ${realizedStr} + ${divStr} = ${totalStr}（總報酬率 ${formatRatePercent(metrics.totalReturnRate)}）`,
          inputs: [
            {
              label: '投資總市值',
              value: formatMinorCurrency(metrics.totalMarketValueTwd, 'TWD'),
            },
            {
              label: '目前持股總成本',
              value: formatMinorCurrency(metrics.totalCostTwd, 'TWD'),
            },
            { label: '未實現損益', value: unrealizedStr },
            { label: '已實現損益', value: realizedStr },
            { label: '累計股利收入', value: divStr },
            { label: '總報酬金額', value: totalStr },
            {
              label: '總報酬率',
              value: formatRatePercent(metrics.totalReturnRate),
            },
          ],
          asOfDate: metrics.asOfDate,
        },
        freshness: metrics.hasStaleQuotes ? 'stale' : 'fresh',
      });
    } else {
      setActiveFormula({
        formula: {
          title: '投資組合年化報酬率（XIRR）',
          formula: '求解 r 使 Σ [ CF_i(TWD) ÷ (1 + r)^((d_i − d_0) / 365) ] = 0',
          substituted:
            metrics.xirr !== null
              ? `彙總全部標的之 TWD 現金流與基準日（${metrics.asOfDate}）期末總市值 ${formatMinorCurrency(metrics.totalMarketValueTwd, 'TWD')}，求得年化 r = ${formatRatePercent(metrics.xirr)}`
              : '投資組合現金流尚不足以收斂求解 XIRR',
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
        freshness: metrics.hasStaleQuotes ? 'stale' : 'fresh',
      });
    }
  };

  return (
    <div className="space-y-4">
      {/* 標題與新增交易按鈕 */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-base font-bold text-neutral-900 dark:text-white">
            投資績效（平均成本法）
          </h1>
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
            點擊任一標的或績效指標，展開含稅費明細與計算公式
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingTrade(null);
            setTradeSheetOpen(true);
          }}
          className="inline-flex items-center gap-1 rounded-xl bg-neutral-950 px-3 py-1.5 text-xs font-semibold text-white dark:bg-white dark:text-neutral-950"
        >
          <Plus className="h-3.5 w-3.5" />
          新增交易
        </button>
      </div>

      {/* 組合總覽卡片（黑曜石主視覺卡） */}
      {metrics && (
        <section className="wn-hero-card rounded-3xl p-5">
          <div className="relative flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium tracking-wide text-neutral-400">
                持股總市值（TWD）
              </p>
              <p className="mt-1.5 text-3xl font-bold tracking-tight tabular-nums text-white">
                {formatMinorCurrency(metrics.totalMarketValueTwd, 'TWD')}
              </p>
            </div>

            <button
              type="button"
              onClick={() => openPortfolioFormula('xirr')}
              className="rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-right transition hover:bg-white/15"
            >
              <span className="flex items-center justify-end gap-1 text-[10px] text-neutral-300">
                年化 XIRR <Info className="h-3 w-3" />
              </span>
              <span
                className={cn(
                  'mt-0.5 block text-sm font-bold tabular-nums',
                  metrics.xirr === null
                    ? 'text-neutral-400'
                    : metrics.xirr >= 0
                      ? 'text-gain'
                      : 'text-loss',
                )}
              >
                {formatRatePercent(metrics.xirr)}
              </span>
            </button>
          </div>

          <div className="relative mt-4 grid grid-cols-3 gap-2 border-t border-white/10 pt-3.5 text-xs">
            <button
              type="button"
              onClick={() => openPortfolioFormula('totalReturn')}
              className="rounded-xl p-1.5 text-left transition hover:bg-white/10"
            >
              <p className="text-[11px] text-neutral-400">未實現損益</p>
              <p
                className={cn(
                  'mt-0.5 font-bold tabular-nums',
                  metrics.unrealizedPnlTwd >= 0 ? 'text-gain' : 'text-loss',
                )}
              >
                {formatMinorCurrency(metrics.unrealizedPnlTwd, 'TWD', {
                  showSign: true,
                })}
              </p>
            </button>

            <button
              type="button"
              onClick={() => openPortfolioFormula('totalReturn')}
              className="rounded-xl p-1.5 text-left transition hover:bg-white/10"
            >
              <p className="text-[11px] text-neutral-400">已實現＋股利</p>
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
              className="rounded-xl p-1.5 text-left transition hover:bg-white/10"
            >
              <p className="text-[11px] text-neutral-400">總報酬率</p>
              <p
                className={cn(
                  'mt-0.5 font-bold tabular-nums',
                  (metrics.totalReturnRate ?? 0) >= 0
                    ? 'text-gain'
                    : 'text-loss',
                )}
              >
                {formatRatePercent(metrics.totalReturnRate)}
              </p>
            </button>
          </div>
        </section>
      )}

      {missingQuotePositions.length > 0 && (
        <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            部分持股（
            {missingQuotePositions.map((p) => p.symbol).join('、')}
            ）目前尚無收盤報價，請至 GitHub Actions 手動執行「Update TW Market
            Prices」立即抓取最近開盤日收盤價。
          </span>
        </div>
      )}

      {missingQuotePositions.length === 0 && staleQuotePositions.length > 0 && (
        <div className="flex items-start gap-2 rounded-2xl border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900/70 dark:text-neutral-300">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-neutral-500 dark:text-neutral-400" />
          <span>
            目前以最新可用收盤價計算市值與損益（若遇週末、國定假日或連假休市屬正常現象，系統將於次一交易日
            15:30 後自動更新）。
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
      <div className="grid grid-cols-2 rounded-xl bg-neutral-200/70 p-1 dark:bg-neutral-800">
        <button
          type="button"
          onClick={() => setTab('positions')}
          className={cn(
            'rounded-lg py-1.5 text-xs font-semibold transition',
            tab === 'positions'
              ? 'bg-white text-neutral-900 shadow-2xs dark:bg-[#141414] dark:text-white'
              : 'text-neutral-600 dark:text-neutral-400',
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
              ? 'bg-white text-neutral-900 shadow-2xs dark:bg-[#141414] dark:text-white'
              : 'text-neutral-600 dark:text-neutral-400',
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
              className="h-28 animate-pulse rounded-2xl bg-neutral-200/70 dark:bg-neutral-800/70"
            />
          ))}
        </div>
      ) : tab === 'positions' ? (
        !metrics || metrics.positions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-neutral-300 bg-white p-8 text-center text-sm text-neutral-500 dark:border-neutral-700 dark:bg-[#141414] dark:text-neutral-400">
            尚未記錄任何股票或 ETF 交易，點擊右上角「新增交易」開始追蹤真實績效。
          </div>
        ) : (
          <ul className="space-y-3">
            {metrics.positions.map((pos) => (
              <li
                key={pos.symbol}
                className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-2xs dark:border-neutral-800 dark:bg-[#141414]"
              >
                {/* 點擊標題區即可展開完整計算明細抽屜 */}
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      openPositionBreakdown(pos.symbol, 'unrealizedPnl')
                    }
                    className="min-w-0 flex-1 text-left transition hover:opacity-80"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-neutral-900 dark:text-white">
                        {pos.symbol}
                      </span>
                      {pos.symbolName !== pos.symbol && (
                        <span className="text-xs text-neutral-500 dark:text-neutral-400">
                          {pos.symbolName}
                        </span>
                      )}
                      {pos.quantity === 0 && (
                        <span className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-[10px] text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                          已清倉
                        </span>
                      )}
                      {pos.quoteFreshness === 'stale' && pos.priceDate && (
                        <span className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-[10px] font-medium text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                          最新可用收盤價：{pos.priceDate}
                        </span>
                      )}
                      {pos.quoteFreshness === 'missing' && (
                        <span className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-[10px] text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                          尚無報價
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
                      持股{' '}
                      {Number(pos.quantity.toFixed(4)).toLocaleString('zh-TW')}{' '}
                      股 · 均價{' '}
                      <span className="font-semibold text-neutral-800 underline decoration-dotted dark:text-neutral-200">
                        {pos.quantity > 0 ? pos.avgCostPerShare.toFixed(2) : '—'}
                      </span>{' '}
                      · 成本{' '}
                      {formatMinorCurrency(pos.totalCostMinor, pos.currency)}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      openPositionBreakdown(pos.symbol, 'marketValue')
                    }
                    className="shrink-0 text-right"
                  >
                    <p className="inline-flex items-center gap-0.5 text-base font-bold tabular-nums text-neutral-900 dark:text-white">
                      {pos.marketValueMinor !== null
                        ? formatMinorCurrency(
                            pos.marketValueMinor,
                            pos.currency,
                          )
                        : '—'}
                      <ChevronRight className="h-4 w-4 text-neutral-400" />
                    </p>
                    <p className="text-[10px] text-neutral-500 dark:text-neutral-400">
                      {pos.marketPrice !== null && pos.priceDate
                        ? `收盤 ${pos.marketPrice} · 資料日期：${pos.priceDate}`
                        : '尚無報價 · 點擊查看說明'}
                    </p>
                  </button>
                </div>

                {/* 可點擊展開公式的 5 項完整績效指標：未實現 / 已實現 / 股利 / 總報酬率 / XIRR */}
                <div className="mt-3 grid grid-cols-3 gap-1.5 border-t border-neutral-100 pt-3 text-center text-[11px] sm:grid-cols-5 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() =>
                      openPositionBreakdown(pos.symbol, 'unrealizedPnl')
                    }
                    className="rounded-xl bg-neutral-50 px-1.5 py-2 transition hover:bg-neutral-100 dark:bg-neutral-800/60 dark:hover:bg-neutral-800"
                  >
                    <p className="text-[10px] text-neutral-500 dark:text-neutral-400">
                      未實現損益
                    </p>
                    <p
                      className={cn(
                        'mt-0.5 font-bold tabular-nums',
                        pos.unrealizedPnlMinor === null
                          ? 'text-neutral-400'
                          : pos.unrealizedPnlMinor >= 0
                            ? 'text-gain'
                            : 'text-loss',
                      )}
                    >
                      {pos.unrealizedPnlMinor !== null
                        ? formatMinorCurrency(
                            pos.unrealizedPnlMinor,
                            pos.currency,
                            { showSign: true, showCurrencySymbol: false },
                          )
                        : '—'}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      openPositionBreakdown(pos.symbol, 'realizedPnl')
                    }
                    className="rounded-xl bg-neutral-50 px-1.5 py-2 transition hover:bg-neutral-100 dark:bg-neutral-800/60 dark:hover:bg-neutral-800"
                  >
                    <p className="text-[10px] text-neutral-500 dark:text-neutral-400">
                      已實現損益
                    </p>
                    <p
                      className={cn(
                        'mt-0.5 font-bold tabular-nums',
                        pos.realizedPnlMinor > 0
                          ? 'text-gain'
                          : pos.realizedPnlMinor < 0
                            ? 'text-loss'
                            : 'text-neutral-600 dark:text-neutral-300',
                      )}
                    >
                      {formatMinorCurrency(pos.realizedPnlMinor, pos.currency, {
                        showSign: pos.realizedPnlMinor !== 0,
                        showCurrencySymbol: false,
                      })}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      openPositionBreakdown(pos.symbol, 'cashDividends')
                    }
                    className="rounded-xl bg-neutral-50 px-1.5 py-2 transition hover:bg-neutral-100 dark:bg-neutral-800/60 dark:hover:bg-neutral-800"
                  >
                    <p className="text-[10px] text-neutral-500 dark:text-neutral-400">
                      股利收入
                    </p>
                    <p
                      className={cn(
                        'mt-0.5 font-bold tabular-nums',
                        pos.cashDividendsMinor > 0
                          ? 'text-gain'
                          : 'text-neutral-600 dark:text-neutral-300',
                      )}
                    >
                      {formatMinorCurrency(
                        pos.cashDividendsMinor,
                        pos.currency,
                        {
                          showSign: pos.cashDividendsMinor > 0,
                          showCurrencySymbol: false,
                        },
                      )}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      openPositionBreakdown(pos.symbol, 'totalReturn')
                    }
                    className="rounded-xl bg-neutral-50 px-1.5 py-2 transition hover:bg-neutral-100 dark:bg-neutral-800/60 dark:hover:bg-neutral-800"
                  >
                    <p className="text-[10px] text-neutral-500 dark:text-neutral-400">
                      總報酬率
                    </p>
                    <p
                      className={cn(
                        'mt-0.5 font-bold tabular-nums',
                        pos.totalReturnRate === null
                          ? 'text-neutral-400'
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
                    onClick={() => openPositionBreakdown(pos.symbol, 'xirr')}
                    className="col-span-2 rounded-xl bg-neutral-50 px-1.5 py-2 transition hover:bg-neutral-100 sm:col-span-1 dark:bg-neutral-800/60 dark:hover:bg-neutral-800"
                  >
                    <p className="text-[10px] text-neutral-500 dark:text-neutral-400">
                      年化 XIRR
                    </p>
                    <p
                      className={cn(
                        'mt-0.5 font-bold tabular-nums',
                        pos.xirr === null
                          ? 'text-neutral-400'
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
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs font-medium outline-none dark:border-neutral-700 dark:bg-[#141414]"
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
            <div className="rounded-2xl border border-dashed border-neutral-300 bg-white p-8 text-center text-sm text-neutral-500 dark:border-neutral-700 dark:bg-[#141414] dark:text-neutral-400">
              尚無交易紀錄
            </div>
          ) : (
            <ul className="divide-y divide-neutral-100 overflow-hidden rounded-2xl border border-neutral-200 bg-white dark:divide-neutral-800 dark:border-neutral-800 dark:bg-[#141414]">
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
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800/50"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-[10px] font-semibold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
                            {TRADE_TYPE_BADGE[trade.type]}
                          </span>
                          <span className="text-sm font-bold text-neutral-900 dark:text-white">
                            {trade.symbol}
                          </span>
                          {trade.symbolName && (
                            <span className="truncate text-xs text-neutral-500">
                              {trade.symbolName}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                          {trade.tradeDate} · {detail}
                        </p>
                      </div>

                      <span className="shrink-0 text-sm font-bold tabular-nums text-neutral-900 dark:text-white">
                        {formatMinorCurrency(
                          trade.netCashflowMinor,
                          trade.currency,
                          { showSign: true },
                        )}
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

      <PositionBreakdownDrawer
        position={activePositionDetail}
        initialFocusKey={selectedPosition?.focusKey ?? 'unrealizedPnl'}
        onClose={() => setSelectedPosition(null)}
      />

      <FormulaModalSheet
        formula={activeFormula?.formula ?? null}
        quoteFreshness={activeFormula?.freshness}
        onClose={() => setActiveFormula(null)}
      />
    </div>
  );
}
