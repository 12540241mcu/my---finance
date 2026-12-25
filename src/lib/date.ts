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
 * 台灣固定國定假日（MM-DD）：元旦、和平紀念日、兒童／清明節、勞動節、國慶日、行憲紀念日。
 * 用於判斷台股休市日，避免國定假日或連假期間誤報過期警示。
 */
const TAIWAN_FIXED_HOLIDAYS_MM_DD = new Set([
  '01-01',
  '02-28',
  '04-04',
  '04-05',
  '05-01',
  '10-10',
  '12-25',
]);

export function isTaiwanFixedPublicHoliday(date: IsoDateString): boolean {
  if (!ISO_DATE_RE.test(date)) return false;
  return TAIWAN_FIXED_HOLIDAYS_MM_DD.has(date.slice(5, 10));
}

function formatUtcMsToIso(ms: number): IsoDateString {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 計算兩個日期之間經過的「工作日」（週一至週五，不含 start，含 end）。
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
 * 計算兩個日期之間經過的「台股預估交易日」（排除週六、週日與台灣固定國定假日，不含 start，含 end）。
 */
export function countTradingDaysAfter(start: IsoDateString, end: IsoDateString): number {
  const startMs = parseIsoDateUtcMs(start);
  const endMs = parseIsoDateUtcMs(end);
  if (endMs <= startMs) return 0;

  let tradingDays = 0;
  for (let ms = startMs + MS_PER_DAY; ms <= endMs; ms += MS_PER_DAY) {
    const dayOfWeek = new Date(ms).getUTCDay();
    if (dayOfWeek === 0 || dayOfWeek === 6) continue;
    if (isTaiwanFixedPublicHoliday(formatUtcMsToIso(ms))) continue;
    tradingDays += 1;
  }
  return tradingDays;
}

/**
 * 評估報價新鮮度（考量週末與國定假日休市，避免週五休市或週末誤報）：
 * - 無有效報價日期 → missing
 * - 經過超過 1 個台股預估交易日未更新 → stale（前端以中性「最新可用收盤價：YYYY-MM-DD」呈現）
 * - 否則 → fresh
 */
export function evaluateQuoteFreshness(
  priceDate: IsoDateString | null | undefined,
  asOfDate: IsoDateString,
): QuoteFreshnessStatus {
  if (!priceDate || !ISO_DATE_RE.test(priceDate)) return 'missing';
  try {
    const elapsedTradingDays = countTradingDaysAfter(priceDate, asOfDate);
    return elapsedTradingDays > 1 ? 'stale' : 'fresh';
  } catch {
    return 'missing';
  }
}
