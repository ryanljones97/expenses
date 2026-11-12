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
 * Default date for a new expense while viewing `month`:
 * today in the current month, the last day of a past month, the 1st of a future one.
 */
export function defaultDateFor(month, today = new Date()) {
  const now = todayISO(today);
  const current = monthOf(now);
  if (month === current) return now;
  if (month > current) return `${month}-01`;
  const [y, m] = month.split('-').map(Number);
  return `${month}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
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

/** Fixed monthly items active in `month` (startMonth..endMonth inclusive; no end = ongoing). */
export function fixedInMonth(fixed, month) {
  return fixed.filter((f) => f.startMonth <= month && (!f.endMonth || month <= f.endMonth));
}

export function budgetStatus(incomeCents, remainingCents) {
  if (remainingCents < 0) return 'over';
  if (remainingCents * 100 < incomeCents * WARN_PERCENT) return 'warn';
  return 'ok';
}

/**
 * Everything the main screen needs for one month.
 * byCategory follows the category order and includes empty categories.
 *
 * With a savings goal (a monthly set-aside):
 *   spendable = income - goal
 *   remaining = spendable - spent     (what's left to spend; drives the colour)
 *   saved     = income - spent        (what you actually keep this month)
 */
export function monthSummary({ incomeCents, savingsGoalCents = 0, categories, expenses, fixed = [], month }) {
  assertCents(incomeCents);
  assertCents(savingsGoalCents);
  const ordered = [...categories].sort((a, b) => a.order - b.order);

  // Variable (one-off) expenses: one row per category, including empty ones.
  const variable = expensesInMonth(expenses, month);
  const buckets = new Map(ordered.map((c) => [c.id, { category: c, total: 0, count: 0 }]));
  const uncategorized = { total: 0, count: 0 };
  for (const e of variable) {
    assertCents(e.amountCents);
    const bucket = buckets.get(e.categoryId) ?? uncategorized;
    bucket.total += e.amountCents;
    bucket.count += 1;
  }

  // Fixed monthly items: their own table, grouped by category (only categories that have some).
  const fixedActive = fixedInMonth(fixed, month);
  const groups = new Map();
  for (const f of fixedActive) {
    assertCents(f.amountCents);
    const category = ordered.find((c) => c.id === f.categoryId) ?? null;
    const key = category?.id ?? '';
    if (!groups.has(key)) groups.set(key, { category, total: 0, items: [] });
    const g = groups.get(key);
    g.total += f.amountCents;
    g.items.push(f);
  }
  const rank = (g) => (g.category ? g.category.order : Infinity); // uncategorized last
  const fixedByCategory = [...groups.values()].sort((a, b) => rank(a) - rank(b));
  for (const g of fixedByCategory) g.items.sort((a, b) => b.amountCents - a.amountCents || a.name.localeCompare(b.name));

  const variableTotal = sumCents(variable);
  const fixedTotal = sumCents(fixedActive);
  const totalSpent = variableTotal + fixedTotal;
  const spendable = incomeCents - savingsGoalCents;
  const remaining = spendable - totalSpent;
  const saved = incomeCents - totalSpent;
  return {
    month,
    income: incomeCents,
    savingsGoal: savingsGoalCents,
    spendable,
    byCategory: [...buckets.values()], // variable only
    uncategorized,
    fixedByCategory,
    fixedItems: fixedActive,
    variableTotal,
    fixedTotal,
    totalSpent, // variable + fixed
    remaining,
    saved,
    savings: savingsStatus(savingsGoalCents, saved),
    status: budgetStatus(spendable, remaining),
  };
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
