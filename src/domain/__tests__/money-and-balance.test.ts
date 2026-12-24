import { describe, expect, it } from 'vitest';
import {
  calculateAccountBalanceMinor,
  calculateMonthlyCashflow,
  calculateNetWorthSummary,
  convertToTwd,
  formatMinorCurrency,
  majorToMinor,
  minorToMajor,
} from '@/domain';
import type { Account, FxRateDoc, ManualAsset, Transaction } from '@/types/finance';

const fxRates: Record<string, FxRateDoc> = {
  USD_TWD: {
    pair: 'USD_TWD',
    baseCurrency: 'USD',
    quoteCurrency: 'TWD',
    rate: 32.5,
    rateDate: '2026-12-23',
    source: 'BOT',
    updatedAt: 1700000000000,
  },
};

const baseTs = { createdAt: 1700000000000, updatedAt: 1700000000000 };

describe('money 整數最小單位與匯率換算', () => {
  it('TWD 以元為整數單位、USD 以分為整數單位，避免浮點誤差', () => {
    expect(majorToMinor(150, 'TWD')).toBe(150);
    expect(majorToMinor(19.99, 'USD')).toBe(1999);
    expect(minorToMajor(1999, 'USD')).toBe(19.99);
    expect(formatMinorCurrency(123456, 'TWD')).toBe('NT$123,456');
    expect(formatMinorCurrency(-1999, 'USD')).toBe('-US$19.99');
    expect(formatMinorCurrency(500, 'TWD', { showSign: true })).toBe('+NT$500');
  });

  it('正確將外幣換算為 TWD 整數元並回傳匯率日期', () => {
    const res = convertToTwd(10000, 'USD', fxRates); // US$100.00 * 32.5 = NT$3,250
    expect(res).toEqual({
      twdMinor: 3250,
      rateUsed: 32.5,
      rateDate: '2026-12-23',
      isMissingRate: false,
    });

    const missing = convertToTwd(10000, 'JPY', fxRates);
    expect(missing.isMissingRate).toBe(true);
    expect(missing.twdMinor).toBe(0);
  });
});

describe('balance 帳戶餘額、淨資產與月收支', () => {
  const twdBank: Account = {
    id: 'acc-bank',
    name: '薪轉活存',
    type: 'checking',
    currency: 'TWD',
    initialBalanceMinor: 50000,
    includeInNetWorth: true,
    horizon: 'short',
    assetClass: 'cash',
    sortOrder: 1,
    isArchived: false,
    ...baseTs,
  };

  const creditCard: Account = {
    id: 'acc-cc',
    name: '現金回饋卡',
    type: 'credit_card',
    currency: 'TWD',
    initialBalanceMinor: -5000,
    includeInNetWorth: true,
    horizon: 'short',
    assetClass: 'cash',
    sortOrder: 2,
    isArchived: false,
    ...baseTs,
  };

  const usdAccount: Account = {
    id: 'acc-usd',
    name: '美金活存',
    type: 'foreign_currency',
    currency: 'USD',
    initialBalanceMinor: 100000, // US$1,000.00 -> NT$32,500
    includeInNetWorth: true,
    horizon: 'medium',
    assetClass: 'fx',
    sortOrder: 3,
    isArchived: false,
    ...baseTs,
  };

  const excludedAccount: Account = {
    id: 'acc-excluded',
    name: '代管公積金',
    type: 'cash',
    currency: 'TWD',
    initialBalanceMinor: 20000,
    includeInNetWorth: false,
    horizon: 'short',
    assetClass: 'cash',
    sortOrder: 4,
    isArchived: false,
    ...baseTs,
  };

  const transactions: Transaction[] = [
    {
      id: 'tx-1',
      type: 'income',
      currency: 'TWD',
      accountId: 'acc-bank',
      categoryId: 'cat-salary',
      amountMinor: 40000,
      date: '2026-12-05',
      monthKey: '2026-12',
      ...baseTs,
    },
    {
      id: 'tx-2',
      type: 'expense',
      currency: 'TWD',
      accountId: 'acc-cc',
      categoryId: 'cat-food',
      amountMinor: 3500,
      date: '2026-12-06',
      monthKey: '2026-12',
      ...baseTs,
    },
    {
      id: 'tx-3',
      type: 'transfer',
      currency: 'TWD',
      accountId: 'acc-bank',
      toAccountId: 'acc-cc',
      amountMinor: 5000,
      feeMinor: 15,
      date: '2026-12-10',
      monthKey: '2026-12',
      ...baseTs,
    },
    {
      id: 'tx-4',
      type: 'adjust',
      currency: 'TWD',
      accountId: 'acc-bank',
      amountMinor: -85,
      date: '2026-12-12',
      monthKey: '2026-12',
      ...baseTs,
    },
    {
      id: 'tx-5',
      type: 'expense',
      currency: 'TWD',
      accountId: 'acc-bank',
      categoryId: 'cat-rent',
      amountMinor: 12000,
      date: '2026-12-01',
      monthKey: '2026-12',
      ...baseTs,
    },
  ];

  it('帳戶餘額正確納入期初、收支、轉帳（含手續費）與餘額調整', () => {
    // 50000 + 40000 - (5000 + 15) - 85 - 12000 = 72900
    expect(calculateAccountBalanceMinor(twdBank, transactions)).toBe(72900);
    // -5000 - 3500 + 5000 = -3500
    expect(calculateAccountBalanceMinor(creditCard, transactions)).toBe(-3500);
  });

  it('淨資產 = 資產總額 − 負債總額，且排除不計入淨資產的帳戶並計入手動估值資產', () => {
    const manualAssets: ManualAsset[] = [
      {
        id: 'asset-1',
        name: '儲蓄險解約金',
        assetClass: 'other',
        currency: 'TWD',
        valuationMinor: 100000,
        valuationDate: '2026-12-20',
        includeInNetWorth: true,
        horizon: 'long',
        isArchived: false,
        ...baseTs,
      },
    ];

    const summary = calculateNetWorthSummary({
      accounts: [twdBank, creditCard, usdAccount, excludedAccount],
      transactions,
      manualAssets,
      fxRates,
    });

    // 資產：72,900 (TWD bank) + 32,500 (USD) + 100,000 (manual) = 205,400
    // 負債：3,500 (CC)
    // 淨資產：201,900
    expect(summary.totalAssetsTwd).toBe(205400);
    expect(summary.totalLiabilitiesTwd).toBe(3500);
    expect(summary.netWorthTwd).toBe(201900);
    expect(summary.oldestFxRateDate).toBe('2026-12-23');
    expect(summary.byAssetClassTwd).toEqual({
      cash: 72900,
      fx: 32500,
      other: 100000,
    });
  });

  it('月收支嚴格排除轉帳與餘額調整，並依類別金額降冪排行', () => {
    const monthly = calculateMonthlyCashflow(transactions, '2026-12', fxRates);
    expect(monthly.incomeTwd).toBe(40000);
    expect(monthly.expenseTwd).toBe(15500); // 12000 + 3500
    expect(monthly.netCashflowTwd).toBe(24500);
    expect(monthly.expenseByCategory[0].categoryId).toBe('cat-rent');
    expect(monthly.expenseByCategory[1].categoryId).toBe('cat-food');
  });
});
