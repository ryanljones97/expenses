// Pure month/totals math. Dates are "YYYY-MM-DD" strings, months "YYYY-MM",
// so month membership is a string prefix and never depends on time zones.
import { assertCents } from './money.js';

/** Remaining below this percent of income shows yellow. */
export const WARN_PERCENT = 20;

const pad = (n) => String(n).padStart(2, '0');

export function todayISO(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function currentMonth(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function monthOf(isoDate) {
  return isoDate.slice(0, 7);
}

/** shiftMonth("2026-12", 1) -> "2027-01" */
export function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

/**
 * Default date for a new entry while viewing a period [start, end]:
 * today if it's inside, the last day of a past period, the first day of a future one.
 */
export function defaultDateIn(start, end, today = new Date()) {
  const now = todayISO(today);
  if (now < start) return start;
  if (now > end) return end;
  return now;
}

/** Same as defaultDateIn for a whole month ("YYYY-MM"). */
export function defaultDateFor(month, today = new Date()) {
  return defaultDateIn(`${month}-01`, `${month}-${pad(daysInMonth(month))}`, today);
}

// --- calendar helpers (all UTC, so no time-zone or DST surprises) ------------

const DAY_MS = 86400000;
const toUTC = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const fromUTC = (ms) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

export function addDays(iso, n) {
  return fromUTC(toUTC(iso) + n * DAY_MS);
}

export function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Sunday on or before the date. */
export function weekStart(iso) {
  return addDays(iso, -new Date(toUTC(iso)).getUTCDay());
}

/** True for a real calendar date in YYYY-MM-DD form (rejects 2026-02-30). */
export function isISODate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function monthLabel(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export function sumCents(expenses) {
  let total = 0;
  for (const e of expenses) {
    assertCents(e.amountCents);
    total += e.amountCents;
  }
  return total;
}

export function expensesInMonth(expenses, month) {
  return expenses.filter((e) => monthOf(e.date) === month);
}

/** Fixed monthly items active in `month` (startMonth..endMonth inclusive; no end = ongoing), not skipped. */
export function fixedInMonth(fixed, month) {
  return fixed.filter((f) => fixedCountsIn(f, month));
}

/** Does a fixed item count in this month? Skipped months don't. */
export function fixedCountsIn(f, month) {
  return f.startMonth <= month && (!f.endMonth || month <= f.endMonth) && !(f.skips ?? []).includes(month);
}

/** Running in this month but skipped (removed for this month only). */
export function fixedSkippedIn(f, month) {
  return f.startMonth <= month && (!f.endMonth || month <= f.endMonth) && (f.skips ?? []).includes(month);
}

export function budgetStatus(incomeCents, remainingCents) {
  if (remainingCents < 0) return 'over';
  if (remainingCents * 100 < incomeCents * WARN_PERCENT) return 'warn';
  return 'ok';
}

// --- periods: week / month / year --------------------------------------------

export const PERIODS = ['week', 'month', 'year'];

/** The week, month or year containing `anchor` ("YYYY-MM-DD"). */
export function periodRange(kind, anchor) {
  if (kind === 'week') {
    const start = weekStart(anchor);
    return { kind, start, end: addDays(start, 6) };
  }
  if (kind === 'year') {
    const y = anchor.slice(0, 4);
    return { kind, start: `${y}-01-01`, end: `${y}-12-31` };
  }
  const m = monthOf(anchor);
  return { kind: 'month', start: `${m}-01`, end: `${m}-${pad(daysInMonth(m))}`, month: m };
}

/** Move the anchor one period back (-1) or forward (+1). Lands on today if that's the current period. */
export function shiftPeriod(kind, anchor, delta, today = new Date()) {
  let next;
  if (kind === 'week') next = addDays(anchor, 7 * delta);
  else if (kind === 'year') next = `${Number(anchor.slice(0, 4)) + delta}-${anchor.slice(5, 7)}-01`;
  else next = `${shiftMonth(monthOf(anchor), delta)}-01`;
  const now = todayISO(today);
  return periodRange(kind, next).start === periodRange(kind, now).start ? now : next;
}

export function isCurrentPeriod(kind, anchor, today = new Date()) {
  return periodRange(kind, anchor).start === periodRange(kind, todayISO(today)).start;
}

const utcFmt = (iso, opts) => new Date(toUTC(iso)).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts });

export function periodLabel(range) {
  if (range.kind === 'year') return range.start.slice(0, 4);
  if (range.kind === 'month') return monthLabel(range.month);
  const sameYear = range.start.slice(0, 4) === range.end.slice(0, 4);
  const from = utcFmt(range.start, sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
  return `${from} – ${utcFmt(range.end, { month: 'short', day: 'numeric', year: 'numeric' })}`;
}

/** Each month the range touches, with how many of its days are covered. */
export function monthSlices(start, end) {
  const slices = [];
  for (let m = monthOf(start); m <= monthOf(end); m = shiftMonth(m, 1)) {
    const dim = daysInMonth(m);
    const from = start > `${m}-01` ? start : `${m}-01`;
    const to = end < `${m}-${pad(dim)}` ? end : `${m}-${pad(dim)}`;
    slices.push({ month: m, first: Number(from.slice(8)), covered: (toUTC(to) - toUTC(from)) / DAY_MS + 1, dim });
  }
  return slices;
}

/** A biweekly paycheck as an average month: 26 paychecks a year ÷ 12. */
export function paycheckToMonthly(paycheckCents) {
  return Math.round((paycheckCents * 26) / 12);
}

/** A monthly amount as an average week: × 12 months ÷ 52 weeks. Same every week. */
export function weeklyAmount(cents) {
  return Math.round((cents * 12) / 52);
}

/**
 * A monthly amount's share of some days of that month. Rounded as a running
 * total through the month, so a month's pieces add up to exactly the amount.
 */
export function prorate(cents, { first = 1, covered, dim }) {
  const upTo = (day) => Math.round((cents * day) / dim);
  return upTo(first - 1 + covered) - upTo(first - 1);
}

/** A weekly amount as an average month: 52 weeks a year ÷ 12. */
export function weeklyToMonthly(cents) {
  return Math.round((cents * 52) / 12);
}

/**
 * Everything the main screen needs for one week, month or year.
 *
 * - Dated items (variable expenses, extra income) count where they're dated.
 * - Regular pay is the same every week: half a paycheck, or monthly × 12 ÷ 52.
 * - Fixed expenses and the set-aside are monthly, split by days: a week
 *   gets 7/31 of a December bill, and a week across two months takes each
 *   month's days from that month's bill (if it counts in that month). So the
 *   weekly pieces of a month add up to exactly the monthly amount.
 *
 *   income    = regular pay (for the period) + extra income in the period
 *   toSavings = set-aside + extra income (goes straight to savings)
 *   spendable = regular pay - set-aside (extra income is never spendable)
 *   remaining = spendable - spent       (what's left to spend; drives the colour)
 *   saved     = remaining + toSavings   (= income - spent: what you actually keep)
 */
export function periodSummary({
  kind = 'month', anchor, incomeCents, savingsGoalCents = 0, categories, expenses, fixed = [], incomes = [],
  paycheckCents = null, // paid every 2 weeks: this much per paycheck (incomeCents is then its monthly average)
  startDate = null, // "YYYY-MM-DD": monthly amounts don't count before the month tracking started
}) {
  assertCents(incomeCents);
  assertCents(savingsGoalCents);
  const range = periodRange(kind, anchor);
  // In the week/month/year tracking started, only days from the start date count.
  const beforeStart = !!startDate && range.end < startDate;
  const from = countedFrom(range, startDate);
  const partialStart = from > range.start;
  const liveSlices = beforeStart ? [] : monthSlices(from, range.end);
  const inRange = (iso) => iso >= from && iso <= range.end;
  const ordered = [...categories].sort((a, b) => a.order - b.order);

  // How much of a monthly amount counts in this period. `counts(month)` says
  // whether it applies in a given month (fixed items start, stop and skip).
  // Before tracking started, monthly amounts (income, set-aside, fixed) don't count.
  const liveDays = liveSlices.reduce((t, sl) => t + sl.covered, 0);
  const partsOf = (cents, counts = () => true) => liveSlices.filter((sl) => counts(sl.month))
    .map((sl) => ({ month: sl.month, days: sl.covered, dim: sl.dim, cents: prorate(cents, sl) }));
  const share = (cents) => partsOf(cents).reduce((t, p) => t + p.cents, 0);

  // Income: the monthly amount for the period, plus extra (ad-hoc) income dated in it.
  // Biweekly pay is spread evenly: half a paycheck a week, 26 paychecks a year.
  const biweekly = paycheckCents != null;
  let baseIncome;
  if (biweekly && kind === 'week') baseIncome = beforeStart ? 0 : Math.round((paycheckCents * liveDays) / 14);
  else if (biweekly && kind === 'year' && !beforeStart && !partialStart) baseIncome = paycheckCents * 26;
  else if (kind === 'week') baseIncome = Math.round((weeklyAmount(incomeCents) * liveDays) / 7); // same every week
  else baseIncome = share(incomeCents);
  // Income with a category is a refund/return: it lowers that category's spending instead.
  const byNewest = (a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
  const extraIncomes = incomes.filter((i) => inRange(i.date) && !i.categoryId).sort(byNewest);
  const refunds = incomes.filter((i) => inRange(i.date) && i.categoryId).sort(byNewest);
  const extraIncomeTotal = sumCents(extraIncomes);
  const income = baseIncome + extraIncomeTotal;
  const savingsGoal = share(savingsGoalCents);

  // Variable (one-off) expenses: one row per category, including empty ones.
  const variable = expenses.filter((e) => inRange(e.date));
  const buckets = new Map(ordered.map((c) => [c.id, { category: c, total: 0, count: 0, refunded: 0 }]));
  const uncategorized = { total: 0, count: 0, refunded: 0 };
  for (const e of variable) {
    assertCents(e.amountCents);
    const bucket = buckets.get(e.categoryId) ?? uncategorized;
    bucket.total += e.amountCents;
    bucket.count += 1;
  }
  for (const r of refunds) {
    assertCents(r.amountCents);
    const bucket = buckets.get(r.categoryId) ?? uncategorized;
    bucket.total -= r.amountCents;
    bucket.refunded += r.amountCents;
  }

  // Fixed items: their own table, grouped by category. periodCents = what counts in this period.
  const fixedItems = [];
  const fixedSkipped = [];
  for (const f of fixed) {
    assertCents(f.amountCents);
    const counts = (m) => fixedCountsIn(f, m);
    const parts = partsOf(f.amountCents, counts); // how much comes from each month
    if (parts.length) fixedItems.push({ ...f, parts, periodCents: parts.reduce((t, p) => t + p.cents, 0) });
    else if (kind === 'month' && fixedSkippedIn(f, range.month)) fixedSkipped.push(f);
  }
  const groups = new Map();
  for (const f of fixedItems) {
    const category = ordered.find((c) => c.id === f.categoryId) ?? null;
    const key = category?.id ?? '';
    if (!groups.has(key)) groups.set(key, { category, total: 0, items: [] });
    const g = groups.get(key);
    g.total += f.periodCents;
    g.items.push(f);
  }
  const rank = (g) => (g.category ? g.category.order : Infinity); // uncategorized last
  const fixedByCategory = [...groups.values()].sort((a, b) => rank(a) - rank(b));
  for (const g of fixedByCategory) g.items.sort((a, b) => b.periodCents - a.periodCents || a.name.localeCompare(b.name));

  const refundTotal = sumCents(refunds);
  const variableTotal = sumCents(variable) - refundTotal; // net of refunds
  const fixedTotal = fixedItems.reduce((t, f) => t + f.periodCents, 0);
  const totalSpent = variableTotal + fixedTotal;
  const toSavings = savingsGoal + extraIncomeTotal;
  const spendable = baseIncome - savingsGoal;
  const remaining = spendable - totalSpent;
  const saved = income - totalSpent;
  return {
    ...range,
    label: periodLabel(range),
    weekly: kind === 'week',
    days: liveDays, // days that count in this period
    beforeStart,
    partialStart, // tracking started partway through this period
    income,
    baseIncome,
    extraIncomes,
    extraIncomeTotal,
    refunds,
    refundTotal,
    savingsGoal,
    toSavings,
    spendable,
    byCategory: [...buckets.values()], // variable only
    uncategorized,
    variableItems: variable,
    fixedByCategory,
    fixedItems,
    fixedSkipped,
    variableTotal,
    fixedTotal,
    totalSpent, // variable + fixed
    remaining,
    saved,
    savings: savingsGoal > 0 ? savingsStatus(toSavings, saved) : 'none',
    status: budgetStatus(spendable, remaining),
  };
}

/**
 * First day that counts in a period: the start date when tracking began partway
 * through it, otherwise the period's first day.
 */
export function countedFrom(range, startDate) {
  return startDate && startDate > range.start && startDate <= range.end ? startDate : range.start;
}

/**
 * Running savings = every week's leftover since tracking started, added up,
 * including the current week so far, so any entry shows right away. A week's leftover is its Week view "Left to spend" + set-aside
 * (income - spending), from the same periodSummary, so the two always agree.
 * An overspent week is negative and pulls the total down.
 * `thisWeek` is the current week's part of `saved`.
 */
export function savingsProgress({ startDate, today = todayISO(), ...data }) {
  if (!startDate || today < startDate) return { saved: 0, thisWeek: 0, weeks: 0, finished: [], current: null };
  const summary = (anchor) => periodSummary({ kind: 'week', anchor, startDate, ...data });
  const current = weekStart(today);
  let saved = 0; // running total, week after week
  const week = (w) => {
    const s = summary(w);
    saved += s.saved;
    return { start: w, label: s.label, income: s.income, spent: s.totalSpent, leftover: s.saved, savedAfter: saved, summary: s };
  };
  const finished = [];
  for (let w = weekStart(startDate); w < current; w = addDays(w, 7)) finished.push(week(w));
  const now = week(current);
  return { saved: now.savedAfter, thisWeek: now.leftover, weeks: finished.length, finished, current: now };
}

/** Entries no week counts: dated before tracking started, or after the current week. */
export function uncountedEntries({ startDate, today = todayISO(), expenses = [], incomes = [] }) {
  const end = addDays(weekStart(today), 6);
  const pick = (test) => ({ expenses: expenses.filter(test), incomes: incomes.filter(test) });
  return { before: pick((x) => !!startDate && x.date < startDate), later: pick((x) => x.date > end && !(startDate && x.date < startDate)) };
}

/** One calendar month ("YYYY-MM"). Kept for callers and tests that think in months. */
export function monthSummary({ month, ...rest }) {
  return { ...periodSummary({ ...rest, kind: 'month', anchor: `${month}-01` }), month };
}

/**
 * 'none'     no goal set
 * 'met'      on track: spending hasn't touched the set-aside
 * 'partial'  dipped into savings, but still saving something
 * 'missed'   nothing saved (spent all income or more)
 */
export function savingsStatus(goalCents, savedCents) {
  if (goalCents <= 0) return 'none';
  if (savedCents >= goalCents) return 'met';
  if (savedCents > 0) return 'partial';
  return 'missed';
}
