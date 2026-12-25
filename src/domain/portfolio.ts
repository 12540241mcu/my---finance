import {
  convertToTwd,
  formatMinorCurrency,
  formatRatePercent,
} from '@/domain/money';
import { calculateXirr } from '@/domain/xirr';
import { evaluateQuoteFreshness } from '@/lib/date';
import { lookupMarketPrice } from '@/lib/symbol';
import {
  CURRENCY_MINOR_UNIT_EXPONENT,
  type CurrencyCode,
  type FormulaBreakdown,
  type FxRateDoc,
  type IsoDateString,
  type MarketPriceDoc,
  type MinorUnit,
  type PortfolioMetrics,
  type PositionCostBreakdown,
  type PositionFormulaKey,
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

const TRADE_CASHFLOW_LABEL: Record<TradeType, string> = {
  buy: '買進投入',
  sell: '賣出領回',
  cashDividend: '現金股利',
  stockDividend: '配股費用',
  split: '股票分割',
};

function compareTradesChronologically(a: Trade, b: Trade): number {
  const dateCmp = a.tradeDate.localeCompare(b.tradeDate);
  if (dateCmp !== 0) return dateCmp;
  const createdCmp = a.createdAt - b.createdAt;
  if (createdCmp !== 0) return createdCmp;
  const typeCmp =
    TRADE_TYPE_SORT_PRIORITY[a.type] - TRADE_TYPE_SORT_PRIORITY[b.type];
  if (typeCmp !== 0) return typeCmp;
  return a.id.localeCompare(b.id);
}

function formatShares(qty: number): string {
  return Number(qty.toFixed(4)).toLocaleString('zh-TW');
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
 * - 回傳含手續費與證交稅之完整成本明細、逐筆已實現事件、XIRR 現金流與代入數值公式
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

  // 成本與稅費完整累計（供展開檢視 100% 追溯）
  let buyGrossMinor = 0;
  let buyFeeMinor = 0;
  let buyTaxMinor = 0;
  let sellGrossMinor = 0;
  let sellFeeMinor = 0;
  let sellTaxMinor = 0;
  let totalSellNetMinor = 0;
  let soldCostBasisMinor = 0;
  let dividendGrossMinor = 0;
  let dividendFeeMinor = 0;
  let dividendTaxMinor = 0;
  let stockDividendShares = 0;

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
        label: TRADE_CASHFLOW_LABEL[trade.type],
      });
    }

    switch (trade.type) {
      case 'buy': {
        const buyCostMinor =
          trade.grossAmountMinor + trade.feeMinor + trade.taxMinor;
        buyGrossMinor += trade.grossAmountMinor;
        buyFeeMinor += trade.feeMinor;
        buyTaxMinor += trade.taxMinor;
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
        const avgCostMinorPerShare =
          quantity > 0 ? totalCostExactMinor / quantity : 0;
        const avgCostPerShareAtSale = avgCostMinorPerShare / minorScale;
        const costBasisExactMinor = avgCostMinorPerShare * trade.quantity;
        const costBasisMinor = Math.round(costBasisExactMinor);
        const proceedsNetMinor =
          trade.grossAmountMinor - trade.feeMinor - trade.taxMinor;
        const pnlMinor = proceedsNetMinor - costBasisMinor;

        sellGrossMinor += trade.grossAmountMinor;
        sellFeeMinor += trade.feeMinor;
        sellTaxMinor += trade.taxMinor;
        totalSellNetMinor += proceedsNetMinor;
        soldCostBasisMinor += costBasisMinor;
        realizedPnlMinor += pnlMinor;

        realizedEvents.push({
          tradeId: trade.id,
          tradeDate: trade.tradeDate,
          symbol,
          quantitySold: trade.quantity,
          grossAmountMinor: trade.grossAmountMinor,
          feeMinor: trade.feeMinor,
          taxMinor: trade.taxMinor,
          avgCostPerShareAtSale,
          proceedsNetMinor,
          costBasisMinor,
          realizedPnlMinor: pnlMinor,
        });

        quantity -= trade.quantity;
        if (quantity <= 1e-9) {
          quantity = 0;
          totalCostExactMinor = 0;
        } else {
          totalCostExactMinor = Math.max(
            0,
            totalCostExactMinor - costBasisExactMinor,
          );
        }
        break;
      }

      case 'cashDividend': {
        const netDividendMinor =
          trade.grossAmountMinor - trade.feeMinor - trade.taxMinor;
        dividendGrossMinor += trade.grossAmountMinor;
        dividendFeeMinor += trade.feeMinor;
        dividendTaxMinor += trade.taxMinor;
        cashDividendsMinor += netDividendMinor;
        break;
      }

      case 'stockDividend': {
        // 配股增加持股數，攤低平均每股成本（若無額外費用，總成本不變）
        const extraCost = trade.feeMinor + trade.taxMinor;
        buyFeeMinor += trade.feeMinor;
        buyTaxMinor += trade.taxMinor;
        stockDividendShares += trade.quantity;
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

  const rawClosePrice = marketPriceDoc?.closePrice;
  const marketPrice =
    typeof rawClosePrice === 'number' &&
    Number.isFinite(rawClosePrice) &&
    rawClosePrice > 0
      ? rawClosePrice
      : null;
  const priceDate = marketPriceDoc?.priceDate?.trim() || null;
  const marketSource = marketPriceDoc?.source?.trim() || null;
  const quoteFreshness =
    quantity > 0
      ? marketPrice === null
        ? 'missing'
        : evaluateQuoteFreshness(priceDate, asOfDate)
      : 'fresh';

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
      label: '期末市值估值',
    });
  }

  const xirr =
    quantity === 0 || marketValueMinor !== null ? calculateXirr(xirrFlows) : null;

  const costBreakdown: PositionCostBreakdown = {
    buyGrossMinor,
    buyFeeMinor,
    buyTaxMinor,
    totalBuyCostMinor,
    sellGrossMinor,
    sellFeeMinor,
    sellTaxMinor,
    totalSellNetMinor,
    soldCostBasisMinor,
    dividendGrossMinor,
    dividendFeeMinor,
    dividendTaxMinor,
    stockDividendShares,
    tradeCount: sortedTrades.length,
  };

  const fmt = (m: MinorUnit, showSign = false) =>
    formatMinorCurrency(m, currency, { showSign });

  const firstFlowDate = xirrFlows[0]?.date ?? '—';

  const formulas: Record<PositionFormulaKey, FormulaBreakdown> = {
    avgCost: {
      title: '平均每股成本（平均成本法）',
      formula: '平均每股成本 = 目前持有總成本（含買進手續費與稅費） ÷ 目前持有股數',
      substituted:
        quantity > 0
          ? `${fmt(totalCostMinor)} ÷ ${formatShares(quantity)} 股 = ${avgCostPerShare.toFixed(2)}`
          : '目前持股為 0 股（已全數清倉）',
      inputs: [
        { label: '累計買進價金', value: fmt(buyGrossMinor) },
        { label: '買進手續費＋稅費', value: fmt(buyFeeMinor + buyTaxMinor) },
        { label: '已賣出結轉成本', value: fmt(soldCostBasisMinor) },
        { label: '目前持有總成本', value: fmt(totalCostMinor) },
        { label: '目前持有股數', value: `${formatShares(quantity)} 股` },
        { label: '平均每股成本', value: avgCostPerShare.toFixed(2) },
      ],
      asOfDate,
    },
    marketValue: {
      title: '最新市值',
      formula: '最新市值 = 目前持有股數 × 最新收盤報價',
      substituted:
        marketPrice !== null && marketValueMinor !== null
          ? `${formatShares(quantity)} 股 × ${marketPrice} = ${fmt(marketValueMinor)}`
          : quantity === 0
            ? '0 股 × — = 0'
            : '尚無市場收盤報價，無法估算市值',
      inputs: [
        { label: '目前持有股數', value: `${formatShares(quantity)} 股` },
        {
          label: '最新收盤報價',
          value: marketPrice !== null ? `${marketPrice}` : '尚無報價',
        },
        { label: '報價來源', value: marketSource ?? '—' },
        {
          label: '最新市值',
          value: marketValueMinor !== null ? fmt(marketValueMinor) : '—',
        },
      ],
      asOfDate: priceDate,
    },
    unrealizedPnl: {
      title: '未實現損益',
      formula: '未實現損益 = 最新市值 − 目前持有總成本（含買進稅費）',
      substituted:
        marketValueMinor !== null && unrealizedPnlMinor !== null
          ? `${fmt(marketValueMinor)} − ${fmt(totalCostMinor)} = ${fmt(unrealizedPnlMinor, true)}`
          : '尚無市場報價，暫無法計算未實現損益',
      inputs: [
        {
          label: '最新市值',
          value: marketValueMinor !== null ? fmt(marketValueMinor) : '—',
        },
        { label: '目前持有總成本', value: fmt(totalCostMinor) },
        {
          label: '未實現損益',
          value:
            unrealizedPnlMinor !== null ? fmt(unrealizedPnlMinor, true) : '—',
        },
        {
          label: '未實現報酬率',
          value:
            unrealizedPnlMinor !== null && totalCostMinor > 0
              ? formatRatePercent(unrealizedPnlMinor / totalCostMinor)
              : '—',
        },
      ],
      asOfDate: priceDate,
    },
    realizedPnl: {
      title: '已實現損益（含手續費與證交稅）',
      formula:
        '已實現損益 = Σ [ (賣出成交價金 − 賣出手續費 − 證交稅) − (賣出股數 × 當時平均每股成本) ]',
      substituted:
        realizedEvents.length > 0
          ? `(${fmt(sellGrossMinor)} − ${fmt(sellFeeMinor)} − ${fmt(sellTaxMinor)}) − ${fmt(soldCostBasisMinor)} = ${fmt(realizedPnlMinor, true)}`
          : '尚無賣出紀錄，已實現損益為 0',
      inputs: [
        { label: '賣出筆數', value: `${realizedEvents.length} 筆` },
        { label: '累計賣出成交價金', value: fmt(sellGrossMinor) },
        { label: '賣出手續費', value: fmt(sellFeeMinor) },
        { label: '證交稅／相關稅費', value: fmt(sellTaxMinor) },
        { label: '賣出淨實收金額', value: fmt(totalSellNetMinor) },
        { label: '賣出部位成本基準', value: fmt(soldCostBasisMinor) },
        { label: '累計已實現損益', value: fmt(realizedPnlMinor, true) },
      ],
      asOfDate,
    },
    cashDividends: {
      title: '股利收入（稅費淨額）',
      formula: '累計淨現金股利 = Σ (稅前現金股利 − 匯費／手續費 − 稅費／補充保費)',
      substituted:
        dividendGrossMinor > 0
          ? `${fmt(dividendGrossMinor)} − ${fmt(dividendFeeMinor)} − ${fmt(dividendTaxMinor)} = ${fmt(cashDividendsMinor, true)}`
          : '尚無現金股利入帳紀錄',
      inputs: [
        { label: '稅前現金股利總額', value: fmt(dividendGrossMinor) },
        { label: '股利匯費／手續費', value: fmt(dividendFeeMinor) },
        { label: '股利稅費／補充保費', value: fmt(dividendTaxMinor) },
        { label: '累計淨現金股利', value: fmt(cashDividendsMinor, true) },
        ...(stockDividendShares > 0
          ? [
              {
                label: '累計配股股數（攤低均價）',
                value: `${formatShares(stockDividendShares)} 股`,
              },
            ]
          : []),
      ],
      asOfDate,
    },
    totalReturn: {
      title: '總報酬與總報酬率',
      formula:
        '總報酬率 = (未實現損益 + 已實現損益 + 累計淨現金股利) ÷ 累計投入總成本',
      substituted:
        unrealizedPnlMinor !== null &&
        totalReturnMinor !== null &&
        totalBuyCostMinor > 0
          ? `(${fmt(unrealizedPnlMinor, true)} + ${fmt(realizedPnlMinor, true)} + ${fmt(cashDividendsMinor, true)}) ÷ ${fmt(totalBuyCostMinor)} = ${formatRatePercent(totalReturnRate)}`
          : '尚缺市場報價或累計投入成本為 0',
      inputs: [
        {
          label: '未實現損益',
          value:
            unrealizedPnlMinor !== null ? fmt(unrealizedPnlMinor, true) : '—',
        },
        { label: '已實現損益', value: fmt(realizedPnlMinor, true) },
        { label: '累計淨現金股利', value: fmt(cashDividendsMinor, true) },
        {
          label: '總報酬金額',
          value: totalReturnMinor !== null ? fmt(totalReturnMinor, true) : '—',
        },
        { label: '累計投入總成本（含稅費）', value: fmt(totalBuyCostMinor) },
        { label: '總報酬率', value: formatRatePercent(totalReturnRate) },
      ],
      asOfDate: priceDate ?? asOfDate,
    },
    xirr: {
      title: '資金加權年化報酬率（XIRR）',
      formula: '求解 r 使 Σ [ CF_i ÷ (1 + r)^((d_i − d_0) / 365) ] = 0',
      substituted:
        xirr !== null
          ? `以首筆現金流日 d_0 = ${firstFlowDate} 起共 ${xirrFlows.length} 筆現金流折現求解，r = ${formatRatePercent(xirr)}`
          : '現金流需至少 2 筆不同日期之正負流向（且具市場估值）方可收斂求解',
      inputs: [
        { label: '首筆現金流日（d_0）', value: firstFlowDate },
        { label: '估值基準日', value: asOfDate },
        { label: '有效現金流筆數', value: `${xirrFlows.length} 筆` },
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
      marketSource,
      quoteFreshness,
      marketValueMinor,
      unrealizedPnlMinor,
      realizedPnlMinor,
      cashDividendsMinor,
      totalReturnMinor,
      totalReturnRate,
      xirr,
      costBreakdown,
      realizedEvents,
      xirrCashFlows: xirrFlows,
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
    const result = calculateSymbolPosition(
      symbol,
      trades,
      lookupMarketPrice(marketPrices, symbol),
      asOfDate,
    );
    const { summary } = result;
    positions.push(summary);

    if (
      summary.quoteFreshness === 'stale' ||
      summary.quoteFreshness === 'missing'
    ) {
      hasStaleQuotes = true;
    }

    const toTwd = (minor: MinorUnit) =>
      convertToTwd(minor, summary.currency, fxRates).twdMinor;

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
        label: cf.label,
      });
    }
  }

  const totalReturnTwd = unrealizedPnlTwd + realizedPnlTwd + cashDividendsTwd;
  const totalReturnRate =
    totalBuyCostTwd > 0 ? totalReturnTwd / totalBuyCostTwd : null;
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
