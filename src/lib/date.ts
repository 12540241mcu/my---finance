import type {
  BudgetKey,
  IsoDateString,
  MonthKey,
  QuoteFreshnessStatus,
  SnapshotDateKey,
} from '@/types/finance';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/**
 * 取得台灣時區（Asia/Taipei）的今日 YYYY-MM-DD 日期字串。
 */
export function getTodayIsoDate(now: Date = new Date()): IsoDateString {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(now);
}

/** 將 YYYY-MM-DD 解析為 UTC 午夜毫秒數（避免本地 DST / 時區偏移） */
export function parseIsoDateUtcMs(date: IsoDateString): number {
  const match = ISO_DATE_RE.exec(date);
  if (!match) {
    throw new Error(`無效的 ISO 日期格式（需為 YYYY-MM-DD）：${date}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`無效的日曆日期：${date}`);
  }
  return ms;
}

/** 兩日期之間的天數差（end - start） */
export function daysBetweenIsoDates(start: IsoDateString, end: IsoDateString): number {
  return Math.round((parseIsoDateUtcMs(end) - parseIsoDateUtcMs(start)) / MS_PER_DAY);
}

export function toMonthKey(date: IsoDateString): MonthKey {
  parseIsoDateUtcMs(date);
  return date.slice(0, 7);
}

export function toSnapshotDateKey(date: IsoDateString): SnapshotDateKey {
  parseIsoDateUtcMs(date);
  return `${date.slice(0, 4)}${date.slice(5, 7)}${date.slice(8, 10)}`;
}

const MONTH_KEY_RE = /^(\d{4})-(\d{2})$/;

/** 將 YYYY-MM 位移指定月數（例如 shiftMonthKey('2026-01', -1) === '2025-12'） */
export function shiftMonthKey(monthKey: MonthKey, deltaMonths: number): MonthKey {
  const match = MONTH_KEY_RE.exec(monthKey);
  if (!match) {
    throw new Error(`無效的月份格式（需為 YYYY-MM）：${monthKey}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new Error(`無效的月份數值：${monthKey}`);
  }
  const date = new Date(Date.UTC(year, month - 1 + deltaMonths, 1));
  const nextY = date.getUTCFullYear();
  const nextM = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${nextY}-${nextM}`;
}

/** 將月份鍵 YYYY-MM 轉為預算文件 ID YYYYMM（例如 '2026-12' -> '202612'） */
export function toBudgetKey(monthKey: MonthKey): BudgetKey {
  const match = MONTH_KEY_RE.exec(monthKey);
  if (!match) {
    throw new Error(`無效的月份格式（需為 YYYY-MM）：${monthKey}`);
  }
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new Error(`無效的月份數值：${monthKey}`);
  }
  return `${match[1]}${match[2]}`;
}

/**
 * 計算兩個日期之間經過的「工作日／交易日」（週一至週五，不含 start，含 end）。
 * 用於判斷報價是否超過 1 個交易日未更新。
 */
export function countWeekdaysAfter(start: IsoDateString, end: IsoDateString): number {
  const startMs = parseIsoDateUtcMs(start);
  const endMs = parseIsoDateUtcMs(end);
  if (endMs <= startMs) return 0;

  let weekdays = 0;
  for (let ms = startMs + MS_PER_DAY; ms <= endMs; ms += MS_PER_DAY) {
    const dayOfWeek = new Date(ms).getUTCDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      weekdays += 1;
    }
  }
  return weekdays;
}

/**
 * 依 PRD 規格判斷報價新鮮度：
 * - 無報價 → missing
 * - 超過 1 個交易日（工作日）未更新 → stale（「價格可能過期」）
 * - 否則 → fresh
 */
export function evaluateQuoteFreshness(
  priceDate: IsoDateString | null | undefined,
  asOfDate: IsoDateString,
): QuoteFreshnessStatus {
  if (!priceDate || !ISO_DATE_RE.test(priceDate)) return 'missing';
  try {
    const elapsedTradingDays = countWeekdaysAfter(priceDate, asOfDate);
    return elapsedTradingDays > 1 ? 'stale' : 'fresh';
  } catch {
    return 'missing';
  }
}
