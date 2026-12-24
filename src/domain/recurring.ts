import { parseIsoDateUtcMs } from '@/lib/date';
import type {
  DueRecurringOccurrence,
  DueRecurringSummary,
  IsoDateString,
  RecurringRule,
  Weekday,
} from '@/types/finance';

const MS_PER_DAY = 86_400_000;

/** 單次檢查每條規則最多補產生的期數，避免單一交易批次超過 Firestore 上限 */
export const MAX_RECURRING_OCCURRENCES_PER_RUN = 60;

export const WEEKDAY_OPTIONS: ReadonlyArray<{ value: Weekday; label: string }> = [
  { value: 1, label: '週一' },
  { value: 2, label: '週二' },
  { value: 3, label: '週三' },
  { value: 4, label: '週四' },
  { value: 5, label: '週五' },
  { value: 6, label: '週六' },
  { value: 0, label: '週日' },
];

export const WEEKDAY_LABEL_MAP: Readonly<Record<Weekday, string>> = {
  0: '週日',
  1: '週一',
  2: '週二',
  3: '週三',
  4: '週四',
  5: '週五',
  6: '週六',
};

function formatUtcMsToIsoDate(ms: number): IsoDateString {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 取得指定西元年月的天數（month 為 1~12） */
export function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * 產生確定性的交易文件 ID（rec_{ruleId}_{yyyymmdd}），
 * 搭配 Firestore Transaction 檢查文件是否存在，確保同一期週期帳目絕不重複產生。
 */
export function buildRecurringTransactionId(
  ruleId: string,
  dueDate: IsoDateString,
): string {
  const compactDate = dueDate.replace(/-/g, '');
  return `rec_${ruleId}_${compactDate}`;
}

/** 產生人類可讀的週期頻率描述（例如「每月 5 日」、「每週一」） */
export function describeRecurringSchedule(
  rule: Pick<RecurringRule, 'frequency' | 'dayOfMonth' | 'dayOfWeek'>,
): string {
  if (rule.frequency === 'monthly') {
    const day = rule.dayOfMonth ?? 1;
    return `每月 ${day} 日`;
  }
  const dow = (rule.dayOfWeek ?? 1) as Weekday;
  return `每${WEEKDAY_LABEL_MAP[dow]}`;
}

function getMonthlyDateForYearMonth(
  year: number,
  month: number,
  dayOfMonth: number,
): IsoDateString {
  const clampedDay = Math.min(Math.max(1, dayOfMonth), getDaysInMonth(year, month));
  return `${year}-${String(month).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

/**
 * 計算單一週期規則截至 asOfDate（含當日）所有到期且尚未產生的日期清單（升冪排列）。
 */
export function computeDueDatesForRule(
  rule: RecurringRule,
  asOfDate: IsoDateString,
  maxOccurrences: number = MAX_RECURRING_OCCURRENCES_PER_RUN,
): IsoDateString[] {
  if (!rule.isActive) return [];

  const upperBound =
    rule.endDate && rule.endDate < asOfDate ? rule.endDate : asOfDate;

  if (upperBound < rule.startDate) return [];
  if (rule.lastGeneratedDate && rule.lastGeneratedDate >= upperBound) return [];

  const results: IsoDateString[] = [];

  if (rule.frequency === 'monthly') {
    const targetDay = rule.dayOfMonth;
    if (targetDay == null || targetDay < 1 || targetDay > 31) return [];

    const scanStart =
      rule.lastGeneratedDate && rule.lastGeneratedDate > rule.startDate
        ? rule.lastGeneratedDate
        : rule.startDate;

    let year = Number(scanStart.slice(0, 4));
    let month = Number(scanStart.slice(5, 7));
    const endYear = Number(upperBound.slice(0, 4));
    const endMonth = Number(upperBound.slice(5, 7));

    while (
      (year < endYear || (year === endYear && month <= endMonth)) &&
      results.length < maxOccurrences
    ) {
      const candidate = getMonthlyDateForYearMonth(year, month, targetDay);
      if (
        candidate >= rule.startDate &&
        candidate <= upperBound &&
        (rule.lastGeneratedDate === null || candidate > rule.lastGeneratedDate)
      ) {
        results.push(candidate);
      }

      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }

    return results;
  }

  // frequency === 'weekly'
  const targetDow = rule.dayOfWeek;
  if (targetDow == null || targetDow < 0 || targetDow > 6) return [];

  const startMs = parseIsoDateUtcMs(rule.startDate);
  const upperBoundMs = parseIsoDateUtcMs(upperBound);
  const startDow = new Date(startMs).getUTCDay();
  const offsetDays = (targetDow - startDow + 7) % 7;
  const firstMs = startMs + offsetDays * MS_PER_DAY;

  let cursorMs = firstMs;
  if (rule.lastGeneratedDate) {
    const lastMs = parseIsoDateUtcMs(rule.lastGeneratedDate);
    if (lastMs >= firstMs) {
      const weeksPassed = Math.floor((lastMs - firstMs) / (7 * MS_PER_DAY)) + 1;
      cursorMs = firstMs + weeksPassed * 7 * MS_PER_DAY;
    }
  }

  while (cursorMs <= upperBoundMs && results.length < maxOccurrences) {
    results.push(formatUtcMsToIsoDate(cursorMs));
    cursorMs += 7 * MS_PER_DAY;
  }

  return results;
}

/**
 * 計算規則下一個應執行的日期（包含已到期未入帳或未來下一期）。
 * 若規則已停用或已超過 endDate，回傳 null。
 */
export function getNextScheduledDate(
  rule: RecurringRule,
): IsoDateString | null {
  if (!rule.isActive) return null;

  if (rule.frequency === 'monthly') {
    const targetDay = rule.dayOfMonth;
    if (targetDay == null || targetDay < 1 || targetDay > 31) return null;

    const anchor =
      rule.lastGeneratedDate && rule.lastGeneratedDate > rule.startDate
        ? rule.lastGeneratedDate
        : rule.startDate;

    let year = Number(anchor.slice(0, 4));
    let month = Number(anchor.slice(5, 7));

    // 最多向前掃描 2 個月即可找到下一個有效月期
    for (let step = 0; step < 3; step += 1) {
      const candidate = getMonthlyDateForYearMonth(year, month, targetDay);
      const afterStart = candidate >= rule.startDate;
      const afterLast =
        rule.lastGeneratedDate === null || candidate > rule.lastGeneratedDate;

      if (afterStart && afterLast) {
        if (rule.endDate && candidate > rule.endDate) return null;
        return candidate;
      }

      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }

    return null;
  }

  // weekly
  const targetDow = rule.dayOfWeek;
  if (targetDow == null || targetDow < 0 || targetDow > 6) return null;

  const startMs = parseIsoDateUtcMs(rule.startDate);
  const startDow = new Date(startMs).getUTCDay();
  const offsetDays = (targetDow - startDow + 7) % 7;
  const firstMs = startMs + offsetDays * MS_PER_DAY;

  let nextMs = firstMs;
  if (rule.lastGeneratedDate) {
    const lastMs = parseIsoDateUtcMs(rule.lastGeneratedDate);
    if (lastMs >= firstMs) {
      const weeksPassed = Math.floor((lastMs - firstMs) / (7 * MS_PER_DAY)) + 1;
      nextMs = firstMs + weeksPassed * 7 * MS_PER_DAY;
    }
  }

  const candidate = formatUtcMsToIsoDate(nextMs);
  if (rule.endDate && candidate > rule.endDate) return null;
  return candidate;
}

/**
 * 彙整所有週期規則截至 asOfDate 的待入帳清單，依到期日升冪排序。
 */
export function collectDueRecurringOccurrences(
  rules: readonly RecurringRule[],
  asOfDate: IsoDateString,
): DueRecurringSummary {
  const items: DueRecurringOccurrence[] = [];
  const touchedRuleIds = new Set<string>();

  for (const rule of rules) {
    const dueDates = computeDueDatesForRule(rule, asOfDate);
    for (const dueDate of dueDates) {
      touchedRuleIds.add(rule.id);
      items.push({
        rule,
        dueDate,
        deterministicTxId: buildRecurringTransactionId(rule.id, dueDate),
      });
    }
  }

  items.sort(
    (a, b) =>
      a.dueDate.localeCompare(b.dueDate) || a.rule.title.localeCompare(b.rule.title),
  );

  return {
    asOfDate,
    items,
    totalCount: items.length,
    ruleCount: touchedRuleIds.size,
  };
}
