import {
  CURRENCY_MINOR_UNIT_EXPONENT,
  type BasisPoints,
  type CurrencyCode,
  type FxRateDoc,
  type IsoDateString,
  type MinorUnit,
} from '@/types/finance';

export function assertIntegerMinor(value: number, fieldName = 'amountMinor'): MinorUnit {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${fieldName} 必須為安全整數最小單位，實際收到：${value}`);
  }
  return value;
}

/** 將主單位金額（例如 12.34 USD 或 150 TWD）轉為整數最小單位（1234 分、150 元） */
export function majorToMinor(major: number, currency: CurrencyCode): MinorUnit {
  if (!Number.isFinite(major)) {
    throw new Error(`無效金額：${major}`);
  }
  const factor = 10 ** CURRENCY_MINOR_UNIT_EXPONENT[currency];
  return Math.round(major * factor);
}

/** 將整數最小單位轉為主單位數值（僅供顯示或匯率換算使用） */
export function minorToMajor(minor: MinorUnit, currency: CurrencyCode): number {
  assertIntegerMinor(minor);
  const factor = 10 ** CURRENCY_MINOR_UNIT_EXPONENT[currency];
  return minor / factor;
}

export interface TwdConversionResult {
  twdMinor: MinorUnit;
  rateUsed: number | null;
  rateDate: IsoDateString | null;
  isMissingRate: boolean;
}

/**
 * 將任意幣別最小單位金額依 fxRates 換算為基準幣別新台幣（整數元）。
 * 若為外幣但缺少對應 `${currency}_TWD` 匯率，回傳 twdMinor = 0 並標記 isMissingRate = true。
 */
export function convertToTwd(
  amountMinor: MinorUnit,
  currency: CurrencyCode,
  fxRates: Readonly<Record<string, FxRateDoc>>,
): TwdConversionResult {
  assertIntegerMinor(amountMinor);

  if (currency === 'TWD') {
    return {
      twdMinor: amountMinor,
      rateUsed: 1,
      rateDate: null,
      isMissingRate: false,
    };
  }

  const pairKey = `${currency}_TWD`;
  const fxDoc = fxRates[pairKey];
  if (!fxDoc || !Number.isFinite(fxDoc.rate) || fxDoc.rate <= 0) {
    return {
      twdMinor: 0,
      rateUsed: null,
      rateDate: null,
      isMissingRate: true,
    };
  }

  const majorAmount = minorToMajor(amountMinor, currency);
  return {
    twdMinor: Math.round(majorAmount * fxDoc.rate),
    rateUsed: fxDoc.rate,
    rateDate: fxDoc.rateDate,
    isMissingRate: false,
  };
}

export interface FormatMoneyOptions {
  showSign?: boolean;
  showCurrencySymbol?: boolean;
}

const CURRENCY_PREFIX: Record<CurrencyCode, string> = {
  TWD: 'NT$',
  USD: 'US$',
  JPY: '¥',
  EUR: '€',
  HKD: 'HK$',
  GBP: '£',
  CNY: 'CN¥',
};

/** 格式化最小單位金額（含千分位與可選正負號） */
export function formatMinorCurrency(
  amountMinor: MinorUnit,
  currency: CurrencyCode = 'TWD',
  options: FormatMoneyOptions = {},
): string {
  assertIntegerMinor(amountMinor);
  const { showSign = false, showCurrencySymbol = true } = options;
  const decimals = CURRENCY_MINOR_UNIT_EXPONENT[currency];
  const majorAbs = Math.abs(minorToMajor(amountMinor, currency));

  const formattedNumber = new Intl.NumberFormat('zh-TW', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(majorAbs);

  const sign = amountMinor < 0 ? '-' : showSign && amountMinor > 0 ? '+' : '';
  const prefix = showCurrencySymbol ? CURRENCY_PREFIX[currency] : '';
  return `${sign}${prefix}${formattedNumber}`;
}

/** 將基點格式化為百分比（例如 500 -> "5.0%"、-235 -> "-2.4%"） */
export function formatBpsPercent(bps: BasisPoints, decimals = 1, showSign = false): string {
  const pct = bps / 100;
  const sign = showSign && pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(decimals)}%`;
}

/** 將小數報酬率格式化為百分比（例如 0.1234 -> "+12.34%"） */
export function formatRatePercent(
  rate: number | null,
  decimals = 2,
  showSign = true,
): string {
  if (rate === null || !Number.isFinite(rate)) return '—';
  const pct = rate * 100;
  const sign = showSign && pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(decimals)}%`;
}
