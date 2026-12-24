import {
  convertToTwd,
  formatMinorCurrency,
  formatRatePercent,
} from '@/domain/money';
import { calculateXirr } from '@/domain/xirr';
import { evaluateQuoteFreshness } from '@/lib/date';
import {
  CURRENCY_MINOR_UNIT_EXPONENT,
  type CurrencyCode,
  type FormulaBreakdown,
  type FxRateDoc,
  type IsoDateString,
  type MarketPriceDoc,
  type MinorUnit,
  type PortfolioMetrics,
  type PositionSummary,
  type RealizedGainEvent,
  type Trade,
  type TradeType,
  type XirrCashFlow,
} from '@/types/finance';

/** 同日同時間戳時，優先處理買入／配股／分割再處理賣出，避免當日沖銷誤判持股不足 */
const TRADE_TYPE_SORT_PRIORITY: Record<TradeType, number> = {
  split: 0,
  stockDividend: 1,
  buy: 2,
  cashDividend: 3,
  sell: 4,
};

function compareTradesChronologically(a: Trade, b: Trade): number {
  const dateCmp = a.tradeDate.localeCompare(b.tradeDate);
  if (dateCmp !== 0) return dateCmp;
  const createdCmp = a.createdAt - b.createdAt;
  if (createdCmp !== 0) return createdCmp;
  const typeCmp = TRADE_TYPE_SORT_PRIORITY[a.type] - TRADE_TYPE_SORT_PRIORITY[b.type];
  if (typeCmp !== 0) return typeCmp;
  return a.id.localeCompare(b.id);
}

export interface SymbolPositionResult {
  summary: PositionSummary;
  realizedEvents: RealizedGainEvent[];
  cashFlows: XirrCashFlow[];
  totalBuyCostMinor: MinorUnit;
}

/**
 * F5 單一標的績效計算（v1.0 平均成本法）：
 * - 所有投資報酬皆由交易紀錄依時間序重演計算，不可手動改寫報酬率
 * - 支援 buy / sell / cashDividend / stockDividend / split
 * - 回傳可直接展開於 UI 的計算公式（FormulaBreakdown）與報價日期
 */
export function calculateSymbolPosition(
  symbol: string,
  trades: readonly Trade[],
  marketPriceDoc: MarketPriceDoc | null | undefined,
  asOfDate: IsoDateString,
): SymbolPositionResult {
  const sortedTrades = trades
    .filter((t) => t.symbol === symbol)
    .sort(compareTradesChronologically);

  if (sortedTrades.length === 0) {
    throw new Error(`標的 ${symbol} 沒有任何交易紀錄`);
  }

  const currency: CurrencyCode = sortedTrades[0].currency;
  const minorScale = 10 ** CURRENCY_MINOR_UNIT_EXPONENT[currency];
  let symbolName = marketPriceDoc?.name ?? symbol;

  let quantity = 0;
  /** 持有部位總成本（以最小金額單位的精確浮點維持，避免部分賣出累計捨入誤差） */
  let totalCostExactMinor = 0;
  /** 累計實際投入總成本（作為總報酬率分母，包含已完全賣出部位） */
  let totalBuyCostMinor = 0;
  let realizedPnlMinor = 0;
  let cashDividendsMinor = 0;

  const realizedEvents: RealizedGainEvent[] = [];
  const cashFlows: XirrCashFlow[] = [];

  for (const trade of sortedTrades) {
    if (trade.symbolName) {
      symbolName = trade.symbolName;
    }

    if (trade.netCashflowMinor !== 0) {
      cashFlows.push({
        date: trade.tradeDate,
        amountMinor: trade.netCashflowMinor,
      });
    }

    switch (trade.type) {
      case 'buy': {
        const buyCostMinor = trade.grossAmountMinor + trade.feeMinor + trade.taxMinor;
        totalCostExactMinor += buyCostMinor;
        totalBuyCostMinor += buyCostMinor;
        quantity += trade.quantity;
        break;
      }

      case 'sell': {
        if (trade.quantity > quantity + 1e-7) {
          throw new Error(
            `標的 ${symbol} 於 ${trade.tradeDate} 賣出股數（${trade.quantity}）超過目前持股（${quantity}）`,
          );
        }
        const avgCostMinorPerShare = quantity > 0 ? totalCostExactMinor / quantity : 0;
        const costBasisExactMinor = avgCostMinorPerShare * trade.quantity;
        const costBasisMinor = Math.round(costBasisExactMinor);
        const proceedsNetMinor = trade.grossAmountMinor - trade.feeMinor - trade.taxMinor;
        const pnlMinor = proceedsNetMinor - costBasisMinor;

        realizedPnlMinor += pnlMinor;
        realizedEvents.push({
          tradeId: trade.id,
          tradeDate: trade.tradeDate,
          symbol,
          quantitySold: trade.quantity,
          proceedsNetMinor,
          costBasisMinor,
          realizedPnlMinor: pnlMinor,
        });

        quantity -= trade.quantity;
        if (quantity <= 1e-9) {
          quantity = 0;
          totalCostExactMinor = 0;
        } else {
          totalCostExactMinor = Math.max(0, totalCostExactMinor - costBasisExactMinor);
        }
        break;
      }

      case 'cashDividend': {
        const netDividendMinor = trade.grossAmountMinor - trade.feeMinor - trade.taxMinor;
        cashDividendsMinor += netDividendMinor;
        break;
      }

      case 'stockDividend': {
        // 配股增加持股數，攤低平均每股成本（若無額外費用，總成本不變）
        const extraCost = trade.feeMinor + trade.taxMinor;
        quantity += trade.quantity;
        totalCostExactMinor += extraCost;
        totalBuyCostMinor += extraCost;
        break;
      }

      case 'split': {
        // 股票分割／反分割：持股數乘以 splitRatio，總成本不變
        quantity *= trade.splitRatio;
        break;
      }
    }
  }

  const totalCostMinor = Math.round(totalCostExactMinor);
  const avgCostPerShare =
    quantity > 0 ? totalCostExactMinor / minorScale / quantity : 0;

  const marketPrice = marketPriceDoc?.closePrice ?? null;
  const priceDate = marketPriceDoc?.priceDate ?? null;
  const quoteFreshness =
    quantity > 0 ? evaluateQuoteFreshness(priceDate, asOfDate) : 'fresh';

  let marketValueMinor: MinorUnit | null = null;
  let unrealizedPnlMinor: MinorUnit | null = null;

  if (quantity === 0) {
    marketValueMinor = 0;
    unrealizedPnlMinor = 0;
  } else if (marketPrice !== null) {
    marketValueMinor = Math.round(quantity * marketPrice * minorScale);
    unrealizedPnlMinor = marketValueMinor - totalCostMinor;
  }

  const totalReturnMinor =
    unrealizedPnlMinor !== null
      ? unrealizedPnlMinor + realizedPnlMinor + cashDividendsMinor
      : null;

  const totalReturnRate =
    totalReturnMinor !== null && totalBuyCostMinor > 0
      ? totalReturnMinor / totalBuyCostMinor
      : null;

  const xirrFlows: XirrCashFlow[] = [...cashFlows];
  if (quantity > 0 && marketValueMinor !== null && marketValueMinor > 0) {
    xirrFlows.push({
      date: asOfDate,
      amountMinor: marketValueMinor,
    });
  }

  const xirr =
    quantity === 0 || marketValueMinor !== null ? calculateXirr(xirrFlows) : null;

  const formulas: Record<string, FormulaBreakdown> = {
    avgCost: {
      title: '平均每股成本（平均成本法）',
      formula: '目前持有總成本 ÷ 目前持有股數',
      inputs: [
        { label: '目前持有總成本', value: formatMinorCurrency(totalCostMinor, currency) },
        { label: '目前持有股數', value: `${Number(quantity.toFixed(4))} 股` },
        { label: '平均每股成本', value: avgCostPerShare.toFixed(2) },
      ],
      asOfDate,
    },
    marketValue: {
      title: '最新市值',
      formula: '目前持有股數 × 最新收盤價',
      inputs: [
        { label: '目前持有股數', value: `${Number(quantity.toFixed(4))} 股` },
        { label: '最新收盤價', value: marketPrice !== null ? `${marketPrice}` : '尚無報價' },
        {
          label: '市值',
          value:
            marketValueMinor !== null ? formatMinorCurrency(marketValueMinor, currency) : '—',
        },
      ],
      asOfDate: priceDate,
    },
    unrealizedPnl: {
      title: '未實現損益',
      formula: '最新市值 − 目前持有總成本',
      inputs: [
        {
          label: '最新市值',
          value:
            marketValueMinor !== null ? formatMinorCurrency(marketValueMinor, currency) : '—',
        },
        { label: '目前持有總成本', value: formatMinorCurrency(totalCostMinor, currency) },
      ],
      asOfDate: priceDate,
    },
    totalReturn: {
      title: '總報酬與總報酬率',
      formula: '(未實現損益 + 已實現損益 + 累計淨現金股利) ÷ 累計投入總成本',
      inputs: [
        {
          label: '未實現損益',
          value:
            unrealizedPnlMinor !== null
              ? formatMinorCurrency(unrealizedPnlMinor, currency, { showSign: true })
              : '—',
        },
        {
          label: '已實現損益',
          value: formatMinorCurrency(realizedPnlMinor, currency, { showSign: true }),
        },
        {
          label: '累計淨現金股利',
          value: formatMinorCurrency(cashDividendsMinor, currency, { showSign: true }),
        },
        { label: '累計投入總成本', value: formatMinorCurrency(totalBuyCostMinor, currency) },
        { label: '總報酬率', value: formatRatePercent(totalReturnRate) },
      ],
      asOfDate: priceDate ?? asOfDate,
    },
    xirr: {
      title: '資金加權年化報酬率（XIRR）',
      formula: '求解 Σ [ CF_i ÷ (1 + XIRR)^((d_i − d_0) / 365) ] = 0',
      inputs: [
        { label: '有效現金流筆數', value: `${xirrFlows.length} 筆` },
        { label: '估值基準日', value: asOfDate },
        { label: 'XIRR 年化報酬率', value: formatRatePercent(xirr) },
      ],
      asOfDate: priceDate ?? asOfDate,
    },
  };

  return {
    summary: {
      symbol,
      symbolName,
      currency,
      quantity,
      avgCostPerShare,
      totalCostMinor,
      marketPrice,
      priceDate,
      quoteFreshness,
      marketValueMinor,
      unrealizedPnlMinor,
      realizedPnlMinor,
      cashDividendsMinor,
      totalReturnMinor,
      totalReturnRate,
      xirr,
      formulas,
    },
    realizedEvents,
    cashFlows: xirrFlows,
    totalBuyCostMinor,
  };
}

/**
 * 計算整體投資組合績效（換算為基準幣別 TWD，並計算組合層級 XIRR）。
 */
export function calculatePortfolioMetrics(
  trades: readonly Trade[],
  marketPrices: Readonly<Record<string, MarketPriceDoc>>,
  fxRates: Readonly<Record<string, FxRateDoc>>,
  asOfDate: IsoDateString,
): PortfolioMetrics {
  const symbols = Array.from(new Set(trades.map((t) => t.symbol))).sort();

  const positions: PositionSummary[] = [];
  const portfolioCashFlows: XirrCashFlow[] = [];

  let totalCostTwd = 0;
  let totalBuyCostTwd = 0;
  let totalMarketValueTwd = 0;
  let unrealizedPnlTwd = 0;
  let realizedPnlTwd = 0;
  let cashDividendsTwd = 0;
  let hasStaleQuotes = false;

  for (const symbol of symbols) {
    const result = calculateSymbolPosition(symbol, trades, marketPrices[symbol], asOfDate);
    const { summary } = result;
    positions.push(summary);

    if (summary.quoteFreshness === 'stale' || summary.quoteFreshness === 'missing') {
      hasStaleQuotes = true;
    }

    const toTwd = (minor: MinorUnit) => convertToTwd(minor, summary.currency, fxRates).twdMinor;

    totalCostTwd += toTwd(summary.totalCostMinor);
    totalBuyCostTwd += toTwd(result.totalBuyCostMinor);
    realizedPnlTwd += toTwd(summary.realizedPnlMinor);
    cashDividendsTwd += toTwd(summary.cashDividendsMinor);

    if (summary.marketValueMinor !== null) {
      totalMarketValueTwd += toTwd(summary.marketValueMinor);
    }
    if (summary.unrealizedPnlMinor !== null) {
      unrealizedPnlTwd += toTwd(summary.unrealizedPnlMinor);
    }

    for (const cf of result.cashFlows) {
      portfolioCashFlows.push({
        date: cf.date,
        amountMinor: toTwd(cf.amountMinor),
      });
    }
  }

  const totalReturnTwd = unrealizedPnlTwd + realizedPnlTwd + cashDividendsTwd;
  const totalReturnRate = totalBuyCostTwd > 0 ? totalReturnTwd / totalBuyCostTwd : null;
  const xirr = calculateXirr(portfolioCashFlows);

  return {
    asOfDate,
    currency: 'TWD',
    totalCostTwd,
    totalMarketValueTwd,
    unrealizedPnlTwd,
    realizedPnlTwd,
    cashDividendsTwd,
    totalReturnTwd,
    totalReturnRate,
    xirr,
    positions,
    hasStaleQuotes,
  };
}

export interface AccountInvestmentValuations {
  marketValueByAccountTwd: Record<string, MinorUnit>;
  oldestMarketPriceDate: IsoDateString | null;
}

/**
 * 依帳戶彙總各證券帳戶目前持有部位的 TWD 最新市值，供總淨資產與每日快照計算使用。
 */
export function calculateInvestmentMarketValueByAccountTwd(
  trades: readonly Trade[],
  marketPrices: Readonly<Record<string, MarketPriceDoc>>,
  fxRates: Readonly<Record<string, FxRateDoc>>,
  asOfDate: IsoDateString,
): AccountInvestmentValuations {
  const tradesByAccount = new Map<string, Trade[]>();
  for (const trade of trades) {
    const list = tradesByAccount.get(trade.accountId) ?? [];
    list.push(trade);
    tradesByAccount.set(trade.accountId, list);
  }

  const marketValueByAccountTwd: Record<string, MinorUnit> = {};
  const priceDates: IsoDateString[] = [];

  for (const [accountId, accountTrades] of tradesByAccount.entries()) {
    const metrics = calculatePortfolioMetrics(
      accountTrades,
      marketPrices,
      fxRates,
      asOfDate,
    );
    marketValueByAccountTwd[accountId] = metrics.totalMarketValueTwd;

    for (const pos of metrics.positions) {
      if (pos.quantity > 0 && pos.priceDate) {
        priceDates.push(pos.priceDate);
      }
    }
  }

  priceDates.sort();
  return {
    marketValueByAccountTwd,
    oldestMarketPriceDate: priceDates.length > 0 ? priceDates[0] : null,
  };
}
