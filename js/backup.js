// Backup (JSON) and spreadsheet export (CSV). Pure functions: no DOM, no IndexedDB.
import { centsToInput } from './money.js';
import { isISODate, monthOf, shiftMonth, currentMonth, savingsProgress, todayISO } from './totals.js';
import { assignColorSlots, cleanName, COLOR_SLOTS } from './categories.js';

export const BACKUP_APP = 'expense-tracker';
// v2 adds extra income, balances and skipped months; v3 adds the tracking start
// date, the savings goal and refund categories; v4 adds biweekly pay; v5 is the same as v4.
// Older files still import.
export const BACKUP_VERSION = 5;

/** data: { incomeCents, savingsGoalCents, categories, expenses, fixed, incomes, balances } */
export function buildBackup(data, now = new Date()) {
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    currency: 'USD',
    settings: {
      incomeCents: data.incomeCents, paycheckCents: data.paycheckCents ?? null, savingsGoalCents: data.savingsGoalCents,
      startDate: data.startDate ?? null, savingsTargetCents: data.savingsTargetCents ?? 0,
    },
    categories: data.categories,
    expenses: data.expenses,
    fixed: data.fixed,
    incomes: data.incomes ?? [],
    balances: data.balances ?? [],
  };
}

// --- import validation ----------------------------------------------------

class BackupError extends Error {}
const fail = (msg) => { throw new BackupError(msg); };
const isCents = (v) => Number.isSafeInteger(v);
const isMonth = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const optStr = (v) => (typeof v === 'string' ? v : undefined);

function uniqueIds(list, label) {
  const seen = new Set();
  list.forEach((item, i) => {
    if (typeof item?.id !== 'string' || !item.id) fail(`${label}[${i}] has no id.`);
    if (seen.has(item.id)) fail(`${label} has a duplicate id: ${item.id}`);
    seen.add(item.id);
  });
}

/**
 * Parse and strictly validate backup JSON text. Returns clean data ready to
 * store, or throws an Error with a human-readable reason. Nothing is written
 * unless the whole file is valid.
 */
export function parseBackup(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    fail('That file isn’t valid JSON.');
  }
  if (!raw || typeof raw !== 'object' || raw.app !== BACKUP_APP) fail('That file isn’t an Expenses backup.');
  if (!Number.isInteger(raw.version) || raw.version > BACKUP_VERSION) {
    fail('This backup was made by a newer version of the app. Update the app first.');
  }

  // settings
  const s = raw.settings ?? {};
  const incomeCents = s.incomeCents ?? 0;
  const savingsGoalCents = s.savingsGoalCents ?? 0;
  if (!isCents(incomeCents) || incomeCents < 0) fail('Income must be whole cents (0 or more).');
  if (!isCents(savingsGoalCents) || savingsGoalCents < 0) fail('Savings goal must be whole cents (0 or more).');
  if (savingsGoalCents > incomeCents) fail('Savings goal is more than income.');
  const paycheckCents = s.paycheckCents ?? null;
  if (paycheckCents != null && (!isCents(paycheckCents) || paycheckCents < 0)) fail('The paycheck must be whole cents (0 or more).');
  const startDate = s.startDate ?? null;
  if (startDate != null && !isISODate(startDate)) fail('The tracking start date must be YYYY-MM-DD.');
  const savingsTargetCents = s.savingsTargetCents ?? 0;
  if (!isCents(savingsTargetCents) || savingsTargetCents < 0) fail('The savings goal must be whole cents (0 or more).');

  // categories
  if (!Array.isArray(raw.categories) || raw.categories.length === 0) fail('The backup has no categories.');
  uniqueIds(raw.categories, 'categories');
  const names = new Set();
  const categories = assignColorSlots(raw.categories.map((c, i) => {
    const name = cleanName(c.name);
    if (!name || name.length > 40) fail(`categories[${i}] needs a name (1–40 characters).`);
    if (names.has(name.toLowerCase())) fail(`Two categories are both called “${name}”.`);
    names.add(name.toLowerCase());
    const slot = Number.isInteger(c.colorSlot) && c.colorSlot >= -1 && c.colorSlot < COLOR_SLOTS ? c.colorSlot : undefined;
    return { id: c.id, name, order: Number.isFinite(c.order) ? c.order : i, ...(slot !== undefined && { colorSlot: slot }) };
  })).sort((a, b) => a.order - b.order).map((c, i) => ({ ...c, order: i }));
  const catIds = new Set(categories.map((c) => c.id));

  // expenses
  const rawExpenses = raw.expenses ?? [];
  if (!Array.isArray(rawExpenses)) fail('expenses must be a list.');
  uniqueIds(rawExpenses, 'expenses');
  const expenses = rawExpenses.map((e, i) => {
    const where = `expenses[${i}]`;
    if (!isCents(e.amountCents) || e.amountCents <= 0) fail(`${where}: amount must be whole cents above 0.`);
    if (!isISODate(e.date)) fail(`${where}: date must be YYYY-MM-DD.`);
    if (!catIds.has(e.categoryId)) fail(`${where}: points to a category that isn’t in the backup.`);
    return {
      id: e.id,
      amountCents: e.amountCents,
      description: str(e.description, 80) || '(no description)',
      date: e.date,
      categoryId: e.categoryId,
      note: str(e.note, 500),
      createdAt: optStr(e.createdAt),
      updatedAt: optStr(e.updatedAt),
    };
  });

  // fixed monthly items
  const rawFixed = raw.fixed ?? [];
  if (!Array.isArray(rawFixed)) fail('fixed must be a list.');
  uniqueIds(rawFixed, 'fixed');
  const fixed = rawFixed.map((f, i) => {
    const where = `fixed[${i}]`;
    const name = str(f.name, 60);
    if (!name) fail(`${where}: needs a name.`);
    if (!isCents(f.amountCents) || f.amountCents <= 0) fail(`${where}: amount must be whole cents above 0.`);
    if (!catIds.has(f.categoryId)) fail(`${where}: points to a category that isn’t in the backup.`);
    if (!isMonth(f.startMonth)) fail(`${where}: startMonth must be YYYY-MM.`);
    if (f.endMonth != null && (!isMonth(f.endMonth) || f.endMonth < f.startMonth)) fail(`${where}: endMonth is invalid.`);
    if (f.skips != null && (!Array.isArray(f.skips) || !f.skips.every(isMonth))) fail(`${where}: skipped months must be YYYY-MM.`);
    const skips = [...new Set(f.skips ?? [])].sort();
    return {
      id: f.id, name, amountCents: f.amountCents, categoryId: f.categoryId, startMonth: f.startMonth, endMonth: f.endMonth ?? null,
      ...(skips.length && { skips }),
    };
  });

  // extra income (v2)
  const rawIncomes = raw.incomes ?? [];
  if (!Array.isArray(rawIncomes)) fail('incomes must be a list.');
  uniqueIds(rawIncomes, 'incomes');
  const incomes = rawIncomes.map((x, i) => {
    const where = `incomes[${i}]`;
    if (!isCents(x.amountCents) || x.amountCents <= 0) fail(`${where}: amount must be whole cents above 0.`);
    if (!isISODate(x.date)) fail(`${where}: date must be YYYY-MM-DD.`);
    if (x.categoryId != null && !catIds.has(x.categoryId)) fail(`${where}: points to a category that isn’t in the backup.`);
    return {
      id: x.id, amountCents: x.amountCents, description: str(x.description, 80) || 'Income', date: x.date,
      note: str(x.note, 500), categoryId: x.categoryId ?? null, createdAt: optStr(x.createdAt), updatedAt: optStr(x.updatedAt),
    };
  });

  // balances (v2) — may be negative
  const rawBalances = raw.balances ?? [];
  if (!Array.isArray(rawBalances)) fail('balances must be a list.');
  uniqueIds(rawBalances, 'balances');
  const balances = rawBalances.map((b, i) => {
    const where = `balances[${i}]`;
    if (!isISODate(b.date)) fail(`${where}: date must be YYYY-MM-DD.`);
    if (!isCents(b.checkingCents) || !isCents(b.savingsCents)) fail(`${where}: balances must be whole cents.`);
    return { id: b.id, date: b.date, checkingCents: b.checkingCents, savingsCents: b.savingsCents, updatedAt: optStr(b.updatedAt) };
  });

  return {
    incomeCents, paycheckCents, savingsGoalCents, startDate, savingsTargetCents,
    categories, expenses, fixed, incomes, balances, exportedAt: optStr(raw.exportedAt),
  };
}

// --- CSV ------------------------------------------------------------------

/** Quote a CSV cell; neutralise spreadsheet formulas (=, +, -, @ at the start). */
export function csvCell(value) {
  let s = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * One row per expense, one per extra income, one per month each fixed item
 * counted in (up to `throughMonth`, default this month; skipped months left
 * out), and one per week of regular pay since tracking started. Sorted by date.
 */
export function buildCsv(data, throughMonth = currentMonth(), today = todayISO()) {
  const { categories, expenses, fixed, incomes = [], startDate } = data;
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const rows = expenses.map((e) => ({
    date: e.date, description: e.description, categoryId: e.categoryId, amountCents: e.amountCents, note: e.note ?? '', type: 'Expense',
  }));
  for (const x of incomes) {
    rows.push({ date: x.date, description: x.description, categoryId: x.categoryId ?? null, amountCents: x.amountCents, note: x.note ?? '', type: x.categoryId ? 'Refund' : 'Income' });
  }
  for (const f of fixed) {
    const last = f.endMonth && f.endMonth < throughMonth ? f.endMonth : throughMonth;
    const first = startDate && monthOf(startDate) > f.startMonth ? monthOf(startDate) : f.startMonth;
    for (let m = first; m <= last; m = shiftMonth(m, 1)) {
      if ((f.skips ?? []).includes(m)) continue;
      rows.push({ date: `${m}-01`, description: f.name, categoryId: f.categoryId, amountCents: f.amountCents, note: '', type: 'Fixed monthly' });
    }
  }
  if (startDate) {
    const p = savingsProgress({ ...data, incomes, today });
    for (const w of [...p.finished, p.current].filter((x) => x?.summary.baseIncome)) {
      rows.push({ date: w.start, description: 'Regular pay for the week', categoryId: null, amountCents: w.summary.baseIncome, note: '', type: 'Regular income' });
    }
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.description.localeCompare(b.description));

  const header = ['Date', 'Month', 'Description', 'Category', 'Amount (USD)', 'Type', 'Note'];
  const lines = [header.join(',')];
  for (const r of rows) {
    lines.push([
      r.date, monthOf(r.date), r.description, r.type === 'Income' || r.type === 'Regular income' ? '' : catName.get(r.categoryId) ?? 'Uncategorized',
      centsToInput(r.amountCents), r.type, r.note,
    ].map(csvCell).join(','));
  }
  // CRLF + BOM so Excel opens it as UTF-8 with proper rows.
  return '﻿' + lines.join('\r\n') + '\r\n';
}

/** One row per week with the full calculation, the same numbers the app shows. */
export function buildWeeklyCsv(data, today = todayISO()) {
  const p = savingsProgress({ ...data, today });
  const header = ['Week starts', 'Week ends', 'Regular income', 'Set-aside', 'Fixed expenses', 'Variable expenses (after refunds)', 'Total expenses',
    'Left to spend (regular income - set-aside - expenses)', 'Variable income (straight to savings)', 'Added to savings (left to spend + set-aside + variable income)', 'Savings so far', 'Status'];
  const lines = [header.join(',')];
  for (const w of [...p.finished, p.current].filter(Boolean)) {
    const s = w.summary;
    const money = [s.baseIncome, s.savingsGoal, s.fixedTotal, s.variableTotal, s.totalSpent, s.remaining, s.extraIncomeTotal, s.saved, w.savedAfter];
    lines.push([s.start, s.end, ...money.map(centsToInput), w === p.current ? 'This week so far' : 'Finished'].join(','));
  }
  return '\ufeff' + lines.join('\r\n') + '\r\n';
}

// --- deleting entries ---------------------------------------------------------

/**
 * Dated entries between `from` and `to` (inclusive; either may be empty for
 * "no limit"): expenses, extra income and refunds, and balance entries.
 * Fixed expenses, categories and settings are not dated entries and are never
 * included. Returns { expenses, incomes, balances }.
 */
export function entriesBetween({ expenses = [], incomes = [], balances = [] }, from = '', to = '') {
  const within = (x) => typeof x.date === 'string' && (!from || x.date >= from) && (!to || x.date <= to);
  return { expenses: expenses.filter(within), incomes: incomes.filter(within), balances: balances.filter(within) };
}
