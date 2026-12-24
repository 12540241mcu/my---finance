import { daysBetweenIsoDates } from '@/lib/date';
import type { XirrCashFlow } from '@/types/finance';

interface NormalizedFlow {
  /** 距離首筆現金流的年數（採 Excel XIRR 標準：天數 / 365） */
  years: number;
  amount: number;
}

const TOLERANCE = 1e-10;
const MAX_NEWTON_ITERATIONS = 100;
const MAX_BISECTION_ITERATIONS = 120;
const MIN_RATE = -0.999999;
const MAX_RATE = 1000;

function npv(rate: number, flows: readonly NormalizedFlow[]): number {
  let sum = 0;
  const base = 1 + rate;
  for (const flow of flows) {
    sum += flow.amount / base ** flow.years;
  }
  return sum;
}

function dNpv(rate: number, flows: readonly NormalizedFlow[]): number {
  let sum = 0;
  const base = 1 + rate;
  for (const flow of flows) {
    if (flow.years === 0) continue;
    sum -= (flow.years * flow.amount) / base ** (flow.years + 1);
  }
  return sum;
}

function normalizeCashFlows(cashFlows: readonly XirrCashFlow[]): NormalizedFlow[] | null {
  // 合併同日現金流並過濾金額為 0 的項目
  const byDate = new Map<string, number>();
  for (const cf of cashFlows) {
    if (!Number.isFinite(cf.amountMinor) || cf.amountMinor === 0) continue;
    byDate.set(cf.date, (byDate.get(cf.date) ?? 0) + cf.amountMinor);
  }

  const entries = Array.from(byDate.entries())
    .filter(([, amount]) => amount !== 0)
    .sort(([dateA], [dateB]) => dateA.localeCompare(dateB));

  if (entries.length < 2) return null;

  let hasPositive = false;
  let hasNegative = false;
  for (const [, amount] of entries) {
    if (amount > 0) hasPositive = true;
    if (amount < 0) hasNegative = true;
  }
  if (!hasPositive || !hasNegative) return null;

  const firstDate = entries[0][0];
  const lastDate = entries[entries.length - 1][0];
  if (daysBetweenIsoDates(firstDate, lastDate) <= 0) return null;

  return entries.map(([date, amount]) => ({
    years: daysBetweenIsoDates(firstDate, date) / 365,
    amount,
  }));
}

function solveWithNewton(flows: readonly NormalizedFlow[], initialGuess: number): number | null {
  let rate = initialGuess;

  for (let i = 0; i < MAX_NEWTON_ITERATIONS; i += 1) {
    if (rate <= MIN_RATE || rate > MAX_RATE || !Number.isFinite(rate)) {
      return null;
    }

    const value = npv(rate, flows);
    if (Math.abs(value) < TOLERANCE) {
      return rate;
    }

    const derivative = dNpv(rate, flows);
    if (!Number.isFinite(derivative) || Math.abs(derivative) < 1e-14) {
      return null;
    }

    const step = value / derivative;
    const nextRate = rate - step;

    if (Math.abs(nextRate - rate) < TOLERANCE) {
      return Math.abs(npv(nextRate, flows)) < 1e-4 ? nextRate : null;
    }

    // 防止單步跳過 -100% 邊界
    rate = nextRate <= MIN_RATE ? (rate + MIN_RATE) / 2 : nextRate;
  }

  return null;
}

function solveWithBisection(flows: readonly NormalizedFlow[]): number | null {
  const probePoints = [
    -0.9999, -0.99, -0.95, -0.9, -0.75, -0.5, -0.25, -0.1, 0,
    0.05, 0.1, 0.2, 0.4, 0.8, 1.5, 3, 6, 15, 50, 200,
  ];

  let low: number | null = null;
  let high: number | null = null;
  let fLow = 0;

  for (let i = 0; i < probePoints.length - 1; i += 1) {
    const a = probePoints[i];
    const b = probePoints[i + 1];
    const fa = npv(a, flows);
    const fb = npv(b, flows);

    if (!Number.isFinite(fa) || !Number.isFinite(fb)) continue;
    if (Math.abs(fa) < TOLERANCE) return a;
    if (Math.abs(fb) < TOLERANCE) return b;

    if ((fa > 0 && fb < 0) || (fa < 0 && fb > 0)) {
      low = a;
      high = b;
      fLow = fa;
      break;
    }
  }

  if (low === null || high === null) return null;

  let lo: number = low;
  let hi: number = high;

  for (let i = 0; i < MAX_BISECTION_ITERATIONS; i += 1) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid, flows);

    if (!Number.isFinite(fMid)) return null;
    if (Math.abs(fMid) < TOLERANCE || Math.abs(hi - lo) < TOLERANCE) {
      return mid;
    }

    if ((fLow > 0 && fMid > 0) || (fLow < 0 && fMid < 0)) {
      lo = mid;
      fLow = fMid;
    } else {
      hi = mid;
    }
  }

  return (lo + hi) / 2;
}

/**
 * 計算資金加權年化報酬率（XIRR，與 Excel XIRR 公式一致，以 365 天為一年）。
 * - 現金流方向：投入為負、領回／股利／期末市值為正
 * - 先以多組初始值嘗試 Newton-Raphson，若未收斂則自動退回二分法求根
 * - 若現金流不足兩筆、缺少正負流向或全為同一日，回傳 null
 */
export function calculateXirr(
  cashFlows: readonly XirrCashFlow[],
  guess = 0.1,
): number | null {
  const flows = normalizeCashFlows(cashFlows);
  if (!flows) return null;

  const guesses = [guess, 0, -0.2, 0.5];
  for (const g of guesses) {
    const solved = solveWithNewton(flows, g);
    if (solved !== null && Number.isFinite(solved)) {
      return solved;
    }
  }

  return solveWithBisection(flows);
}
