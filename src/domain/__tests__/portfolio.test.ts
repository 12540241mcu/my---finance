import { describe, expect, it } from 'vitest';
import {
  calculateInvestmentMarketValueByAccountTwd,
  calculatePortfolioMetrics,
  calculateSymbolPosition,
} from '@/domain';
import { daysBetweenIsoDates } from '@/lib/date';
import { lookupMarketPrice, normalizeSymbolKey } from '@/lib/symbol';
import type { FxRateDoc, MarketPriceDoc, Trade } from '@/types/finance';

const ts = (n: number) => ({ createdAt: n, updatedAt: n });

describe('portfolio F5 投資績效計算（平均成本法、部分賣出、股利、分割、報價過期）', () => {
  it('案例 1：分批買入 + 部分賣出，平均成本、已實現/未實現損益與公式皆正確', () => {
    const trades: Trade[] = [
      {
        id: 't1',
        type: 'buy',
        accountId: 'acc-sec',
        symbol: '2330.TW',
        symbolName: '台積電',
        tradeDate: '2025-01-02',
        currency: 'TWD',
        quantity: 1000,
        unitPrice: 100,
        grossAmountMinor: 100000,
        feeMinor: 142,
        taxMinor: 0,
        netCashflowMinor: -100142,
        ...ts(1),
      },
      {
        id: 't2',
        type: 'buy',
        accountId: 'acc-sec',
        symbol: '2330.TW',
        symbolName: '台積電',
        tradeDate: '2025-07-02',
        currency: 'TWD',
        quantity: 1000,
        unitPrice: 120,
        grossAmountMinor: 120000,
        feeMinor: 171,
        taxMinor: 0,
        netCashflowMinor: -120171,
        ...ts(2),
      },
      {
        id: 't3',
        type: 'sell',
        accountId: 'acc-sec',
        symbol: '2330.TW',
        symbolName: '台積電',
        tradeDate: '2025-10-01',
        currency: 'TWD',
        quantity: 500,
        unitPrice: 130,
        grossAmountMinor: 65000,
        feeMinor: 92,
        taxMinor: 195,
        netCashflowMinor: 64713, // 65000 - 92 - 195
        ...ts(3),
      },
    ];

    const quote: MarketPriceDoc = {
      symbol: '2330.TW',
      name: '台積電',
      market: 'TWSE',
      currency: 'TWD',
      closePrice: 140,
      priceDate: '2026-01-02',
      source: 'TWSE',
      updatedAt: 100,
    };

    const { summary, realizedEvents, cashFlows } = calculateSymbolPosition(
      '2330.TW',
      trades,
      quote,
      '2026-01-02',
    );

    // 總投入：100,142 + 120,171 = 220,313（2000 股）→ 平均成本 = 110.1565
    // 賣出 500 股成本 = round(500 * 110.1565) = 55,078
    // 賣出淨額 = 64,713 → 已實現損益 = 64,713 - 55,078 = 9,635
    // 剩餘 1500 股，剩餘總成本 = round(220,313 - 55,078.25) = 165,235
    // 最新市值 = 1500 * 140 = 210,000 → 未實現損益 = 210,000 - 165,235 = 44,765
    // 總報酬 = 44,765 + 9,635 = 54,400；總報酬率 = 54,400 / 220,313 ≈ 24.6921%
    expect(summary.quantity).toBe(1500);
    expect(summary.avgCostPerShare).toBeCloseTo(110.1565, 4);
    expect(summary.totalCostMinor).toBe(165235);
    expect(summary.realizedPnlMinor).toBe(9635);
    expect(realizedEvents).toHaveLength(1);
    expect(summary.marketValueMinor).toBe(210000);
    expect(summary.unrealizedPnlMinor).toBe(44765);
    expect(summary.totalReturnMinor).toBe(54400);
    expect(summary.totalReturnRate!).toBeCloseTo(54400 / 220313, 5);
    expect(summary.quoteFreshness).toBe('fresh');
    expect(summary.marketSource).toBe('TWSE');
    expect(summary.formulas.marketValue.asOfDate).toBe('2026-01-02');

    // 驗證含手續費與證交稅之完整成本明細與所有 7 組公式皆可追溯
    expect(summary.costBreakdown).toEqual({
      buyGrossMinor: 220000,
      buyFeeMinor: 313,
      buyTaxMinor: 0,
      totalBuyCostMinor: 220313,
      sellGrossMinor: 65000,
      sellFeeMinor: 92,
      sellTaxMinor: 195,
      totalSellNetMinor: 64713,
      soldCostBasisMinor: 55078,
      dividendGrossMinor: 0,
      dividendFeeMinor: 0,
      dividendTaxMinor: 0,
      stockDividendShares: 0,
      tradeCount: 3,
    });
    expect(summary.realizedEvents[0].feeMinor).toBe(92);
    expect(summary.realizedEvents[0].taxMinor).toBe(195);
    expect(summary.formulas.realizedPnl.substituted).toContain('NT$9,635');
    expect(summary.formulas.unrealizedPnl.substituted).toContain('NT$44,765');
    expect(summary.formulas.xirr.substituted).toContain('2025-01-02');
    expect(summary.xirrCashFlows).toHaveLength(4); // 2 buy + 1 sell + 1 terminal MV

    // 驗證 XIRR 符合折現淨現值為 0（誤差 < 0.01 個百分點）
    expect(summary.xirr).not.toBeNull();
    const startDate = cashFlows[0].date;
    const npv = cashFlows.reduce((acc, cf) => {
      const years = daysBetweenIsoDates(startDate, cf.date) / 365;
      return acc + cf.amountMinor / (1 + summary.xirr!) ** years;
    }, 0);
    expect(Math.abs(npv)).toBeLessThan(1e-3);
  });

  it('案例 2：現金股利 + 配股（stockDividend）攤低平均成本並正確計入總報酬與 XIRR', () => {
    const trades: Trade[] = [
      {
        id: 'd1',
        type: 'buy',
        accountId: 'acc-sec',
        symbol: '2884.TW',
        symbolName: '玉山金',
        tradeDate: '2025-01-02',
        currency: 'TWD',
        quantity: 1000,
        unitPrice: 25,
        grossAmountMinor: 25000,
        feeMinor: 35,
        taxMinor: 0,
        netCashflowMinor: -25035,
        ...ts(1),
      },
      {
        id: 'd2',
        type: 'cashDividend',
        accountId: 'acc-sec',
        symbol: '2884.TW',
        tradeDate: '2025-08-15',
        currency: 'TWD',
        grossAmountMinor: 1000,
        feeMinor: 10, // 匯費
        taxMinor: 0,
        netCashflowMinor: 990,
        ...ts(2),
      },
      {
        id: 'd3',
        type: 'stockDividend',
        accountId: 'acc-sec',
        symbol: '2884.TW',
        tradeDate: '2025-08-15',
        currency: 'TWD',
        quantity: 100, // 配股 100 股，總股數變 1100 股
        feeMinor: 0,
        taxMinor: 0,
        netCashflowMinor: 0,
        ...ts(3),
      },
      {
        id: 'd4',
        type: 'sell',
        accountId: 'acc-sec',
        symbol: '2884.TW',
        tradeDate: '2025-11-01',
        currency: 'TWD',
        quantity: 550, // 賣出一半持股（550 股）
        unitPrice: 28,
        grossAmountMinor: 15400,
        feeMinor: 21,
        taxMinor: 46,
        netCashflowMinor: 15333,
        ...ts(4),
      },
    ];

    const quote: MarketPriceDoc = {
      symbol: '2884.TW',
      name: '玉山金',
      market: 'TWSE',
      currency: 'TWD',
      closePrice: 29,
      priceDate: '2026-01-02',
      source: 'TWSE',
      updatedAt: 100,
    };

    const { summary } = calculateSymbolPosition('2884.TW', trades, quote, '2026-01-02');

    // 配股後平均成本：25,035 / 1100 = 22.75909...
    // 賣出 550 股成本 = round(25,035 / 2) = 12,518
    // 已實現損益 = 15,333 - 12,518 = 2,815
    // 剩餘 550 股成本 = 12,518（精確值 12,517.5 -> 四捨五入 12,518）
    // 市值 = 550 * 29 = 15,950 → 未實現 = 15,950 - 12,518 = 3,432
    // 現金股利淨額 = 990
    // 總報酬 = 3,432 + 2,815 + 990 = 7,237
    expect(summary.quantity).toBe(550);
    expect(summary.avgCostPerShare).toBeCloseTo(25035 / 1100, 4);
    expect(summary.cashDividendsMinor).toBe(990);
    expect(summary.realizedPnlMinor).toBe(2815);
    expect(summary.marketValueMinor).toBe(15950);
    expect(summary.unrealizedPnlMinor).toBe(3432);
    expect(summary.totalReturnMinor).toBe(7237);
    expect(summary.xirr).not.toBeNull();
    expect(summary.xirr!).toBeGreaterThan(0.28);
  });

  it('案例 3：股票分割（1 拆 4）維持總成本不變、股數乘 4、每股成本除 4', () => {
    const trades: Trade[] = [
      {
        id: 's1',
        type: 'buy',
        accountId: 'acc-sec',
        symbol: '0050.TW',
        symbolName: '元大台灣50',
        tradeDate: '2025-01-02',
        currency: 'TWD',
        quantity: 1000,
        unitPrice: 200,
        grossAmountMinor: 200000,
        feeMinor: 285,
        taxMinor: 0,
        netCashflowMinor: -200285,
        ...ts(1),
      },
      {
        id: 's2',
        type: 'split',
        accountId: 'acc-sec',
        symbol: '0050.TW',
        tradeDate: '2025-06-18',
        currency: 'TWD',
        splitRatio: 4, // 1 拆 4
        feeMinor: 0,
        taxMinor: 0,
        netCashflowMinor: 0,
        ...ts(2),
      },
    ];

    const quote: MarketPriceDoc = {
      symbol: '0050.TW',
      name: '元大台灣50',
      market: 'TWSE',
      currency: 'TWD',
      closePrice: 55,
      priceDate: '2026-01-02',
      source: 'TWSE',
      updatedAt: 100,
    };

    const { summary } = calculateSymbolPosition('0050.TW', trades, quote, '2026-01-02');

    expect(summary.quantity).toBe(4000);
    expect(summary.totalCostMinor).toBe(200285);
    expect(summary.avgCostPerShare).toBeCloseTo(200285 / 4000, 4);
    expect(summary.marketValueMinor).toBe(220000);
    expect(summary.unrealizedPnlMinor).toBe(19715);
    // 恰好一年（365 天），XIRR 等於 19715 / 200285 ≈ 9.8435%
    expect(Math.abs(summary.xirr! - 19715 / 200285)).toBeLessThan(0.0001);
  });

  it('案例 4：報價超過 1 個交易日未更新標示為 stale，跨週末不誤報', () => {
    const baseTrade: Trade = {
      id: 'q1',
      type: 'buy',
      accountId: 'acc-sec',
      symbol: '00878.TW',
      tradeDate: '2026-12-01',
      currency: 'TWD',
      quantity: 1000,
      unitPrice: 22.5,
      grossAmountMinor: 22500,
      feeMinor: 32,
      taxMinor: 0,
      netCashflowMinor: -22532,
      ...ts(1),
    };

    // 2026-12-18 為週五
    const fridayQuote: MarketPriceDoc = {
      symbol: '00878.TW',
      market: 'TWSE',
      currency: 'TWD',
      closePrice: 23,
      priceDate: '2026-12-18',
      source: 'TWSE',
      updatedAt: 100,
    };

    // 週一（2026-12-21）檢視：僅經過 1 個交易日 → fresh
    expect(
      calculateSymbolPosition('00878.TW', [baseTrade], fridayQuote, '2026-12-21').summary
        .quoteFreshness,
    ).toBe('fresh');

    // 週二（2026-12-22）檢視：已超過 1 個交易日 → stale
    expect(
      calculateSymbolPosition('00878.TW', [baseTrade], fridayQuote, '2026-12-22').summary
        .quoteFreshness,
    ).toBe('stale');

    // 無報價 → missing
    expect(
      calculateSymbolPosition('00878.TW', [baseTrade], null, '2026-12-22').summary
        .quoteFreshness,
    ).toBe('missing');

    // 2026-12-24（週四）收盤，2026-12-25（週五 12/25 國定假日）與週末 12/26-12/27 皆不誤報過期
    const thuQuote: MarketPriceDoc = {
      ...fridayQuote,
      priceDate: '2026-12-24',
    };
    expect(
      calculateSymbolPosition('00878.TW', [baseTrade], thuQuote, '2026-12-25').summary
        .quoteFreshness,
    ).toBe('fresh');
    expect(
      calculateSymbolPosition('00878.TW', [baseTrade], thuQuote, '2026-12-27').summary
        .quoteFreshness,
    ).toBe('fresh');
    expect(
      calculateSymbolPosition('00878.TW', [baseTrade], thuQuote, '2026-12-28').summary
        .quoteFreshness,
    ).toBe('fresh');
  });

  it('案例 5：跨幣別投資組合（TWD + USD）正確彙總成基準幣別 TWD 指標', () => {
    const trades: Trade[] = [
      {
        id: 'p1',
        type: 'buy',
        accountId: 'acc-tw',
        symbol: '0050.TW',
        tradeDate: '2025-01-01',
        currency: 'TWD',
        quantity: 1000,
        unitPrice: 100,
        grossAmountMinor: 100000,
        feeMinor: 0,
        taxMinor: 0,
        netCashflowMinor: -100000,
        ...ts(1),
      },
      {
        id: 'p2',
        type: 'buy',
        accountId: 'acc-us',
        symbol: 'VTI',
        tradeDate: '2025-01-01',
        currency: 'USD',
        quantity: 10,
        unitPrice: 300,
        grossAmountMinor: 300000, // US$3,000.00
        feeMinor: 0,
        taxMinor: 0,
        netCashflowMinor: -300000,
        ...ts(2),
      },
    ];

    const marketPrices: Record<string, MarketPriceDoc> = {
      '0050.TW': {
        symbol: '0050.TW',
        market: 'TWSE',
        currency: 'TWD',
        closePrice: 110,
        priceDate: '2026-01-01',
        source: 'TWSE',
        updatedAt: 100,
      },
      VTI: {
        symbol: 'VTI',
        market: 'US',
        currency: 'USD',
        closePrice: 330,
        priceDate: '2026-01-01',
        source: 'Yahoo',
        updatedAt: 100,
      },
    };

    const fxRates: Record<string, FxRateDoc> = {
      USD_TWD: {
        pair: 'USD_TWD',
        baseCurrency: 'USD',
        quoteCurrency: 'TWD',
        rate: 32,
        rateDate: '2026-01-01',
        source: 'BOT',
        updatedAt: 100,
      },
    };

    const metrics = calculatePortfolioMetrics(trades, marketPrices, fxRates, '2026-01-01');
    // 0050: 成本 100,000 -> 市值 110,000
    // VTI: 成本 US$3,000 * 32 = 96,000 -> 市值 US$3,300 * 32 = 105,600
    expect(metrics.totalCostTwd).toBe(196000);
    expect(metrics.totalMarketValueTwd).toBe(215600);
    expect(metrics.unrealizedPnlTwd).toBe(19600);
    expect(metrics.totalReturnRate!).toBeCloseTo(0.1, 5);
    expect(Math.abs(metrics.xirr! - 0.1)).toBeLessThan(0.0001);
    expect(metrics.hasStaleQuotes).toBe(false);

    const byAccount = calculateInvestmentMarketValueByAccountTwd(
      trades,
      marketPrices,
      fxRates,
      '2026-01-01',
    );
    expect(byAccount.marketValueByAccountTwd['acc-tw']).toBe(110000);
    expect(byAccount.marketValueByAccountTwd['acc-us']).toBe(105600);
    expect(byAccount.oldestMarketPriceDate).toBe('2026-01-01');
  });

  it('案例 6：代號正規化自動相容 0052.TW / 0052.TWO / 0052 查詢，且無效報價不產生 NaN', () => {
    expect(normalizeSymbolKey(' 0052.tw ')).toBe('0052');
    expect(normalizeSymbolKey('00679B.TWO')).toBe('00679B');
    expect(normalizeSymbolKey('0052')).toBe('0052');
    expect(normalizeSymbolKey('VTI')).toBe('VTI');

    const trades: Trade[] = [
      {
        id: 'tw-0052',
        type: 'buy',
        accountId: 'acc-tw',
        symbol: '0052.TW',
        symbolName: '富邦科技',
        tradeDate: '2026-12-20',
        currency: 'TWD',
        quantity: 1000,
        unitPrice: 35,
        grossAmountMinor: 35000,
        feeMinor: 49,
        taxMinor: 0,
        netCashflowMinor: -35049,
        ...ts(1),
      },
    ];

    // Firestore 統一存成 marketPrices/0052
    const normalizedPrices: Record<string, MarketPriceDoc> = {
      '0052': {
        symbol: '0052',
        name: '富邦科技',
        market: 'TWSE',
        currency: 'TWD',
        closePrice: 36.5,
        priceDate: '2026-12-24',
        source: 'TWSE',
        updatedAt: 100,
      },
    };

    expect(lookupMarketPrice(normalizedPrices, '0052.TW')?.closePrice).toBe(36.5);

    const metrics = calculatePortfolioMetrics(
      trades,
      normalizedPrices,
      {},
      '2026-12-25',
    );
    const pos = metrics.positions[0];
    expect(pos.marketPrice).toBe(36.5);
    expect(pos.marketValueMinor).toBe(36500);
    expect(pos.unrealizedPnlMinor).toBe(1451); // 36500 - 35049
    expect(pos.quoteFreshness).toBe('fresh');
    expect(pos.marketSource).toBe('TWSE');

    // 查無報價時安全回傳 null，不產生 NaN
    const missingMetrics = calculatePortfolioMetrics(trades, {}, {}, '2026-12-25');
    const missingPos = missingMetrics.positions[0];
    expect(missingPos.marketPrice).toBeNull();
    expect(missingPos.marketValueMinor).toBeNull();
    expect(missingPos.unrealizedPnlMinor).toBeNull();
    expect(missingPos.quoteFreshness).toBe('missing');
    expect(Number.isNaN(missingMetrics.totalMarketValueTwd)).toBe(false);
  });
});
