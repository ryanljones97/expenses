// Checking & savings balances you enter by hand, month-to-month history and a
// simple forecast. Pure functions: no DOM, no IndexedDB. All amounts are cents.
import { parseCents } from './money.js';
import { isISODate, monthOf, shiftMonth, todayISO } from './totals.js';

/** input: raw form strings { date, checking, savings }. Balances may be negative (overdraft). */
export function validateBalance(input, today = todayISO()) {
  const errors = {};
  if (!isISODate(input.date)) errors.date = 'Pick a valid date';
  else if (input.date > today) errors.date = 'Balances can’t be in the future';
  const checkingCents = parseCents(input.checking);
  if (checkingCents == null) errors.checking = 'Enter an amount like 2450.00';
  const savingsCents = parseCents(input.savings);
  if (savingsCents == null) errors.savings = 'Enter an amount like 10000';
  if (Object.keys(errors).length) return { errors };
  return { balance: { date: input.date, checkingCents, savingsCents } };
}

/**
 * One point per month: the latest entry in each month, oldest month first.
 * [{ month, date, checking, savings, total }]
 */
export function monthlyBalances(entries) {
  const latest = new Map();
  for (const e of entries) {
    const m = monthOf(e.date);
    const cur = latest.get(m);
    if (!cur || e.date > cur.date) latest.set(m, e);
  }
  return [...latest.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, e]) => ({
      month, date: e.date, checking: e.checkingCents, savings: e.savingsCents, total: e.checkingCents + e.savingsCents,
    }));
}

const monthIndex = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;

/** Least-squares slope of y against x (cents per month). Needs 2+ distinct x. */
export function slope(points) {
  const n = points.length;
  const mx = points.reduce((t, p) => t + p.x, 0) / n;
  const my = points.reduce((t, p) => t + p.y, 0) / n;
  let num = 0;
  let den = 0;
  for (const p of points) {
    num += (p.x - mx) * (p.y - my);
    den += (p.x - mx) ** 2;
  }
  return den === 0 ? 0 : num / den;
}

export const FORECAST_MONTHS = 6;
export const TREND_LOOKBACK = 12;

/**
 * Project balances forward from the latest month.
 * - 'trend':  2+ months of history → average monthly change (least-squares line
 *             over the last 12 months), continued from the latest balance.
 * - 'budget': only 1 month → use `budgetMonthly` ({ checking, savings } cents per
 *             month, worked out from the budget by the caller).
 * - 'none':   nothing to go on.
 * Returns { method, perMonth: { checking, savings, total }, points: [{ month, checking, savings, total }] }.
 */
export function forecastBalances(series, { months = FORECAST_MONTHS, budgetMonthly = null } = {}) {
  if (!series.length) return { method: 'none', perMonth: null, points: [] };
  const last = series.at(-1);

  let method;
  let perMonth;
  const recent = series.slice(-TREND_LOOKBACK);
  if (recent.length >= 2) {
    method = 'trend';
    const fit = (key) => slope(recent.map((p) => ({ x: monthIndex(p.month), y: p[key] })));
    perMonth = { checking: Math.round(fit('checking')), savings: Math.round(fit('savings')) };
  } else if (budgetMonthly) {
    method = 'budget';
    perMonth = { checking: Math.round(budgetMonthly.checking), savings: Math.round(budgetMonthly.savings) };
  } else {
    return { method: 'none', perMonth: null, points: [] };
  }
  perMonth.total = perMonth.checking + perMonth.savings;

  const points = [];
  for (let k = 1; k <= months; k++) {
    const checking = last.checking + perMonth.checking * k;
    const savings = last.savings + perMonth.savings * k;
    points.push({ month: shiftMonth(last.month, k), checking, savings, total: checking + savings });
  }
  return { method, perMonth, points };
}
