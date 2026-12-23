// App state in memory + mutations that persist to IndexedDB.
// Validation lives in the pure modules; this file only wires them to storage.
import * as db from './db.js';
import {
  defaultCategories, addCategory, renameCategory, moveCategory, deleteCategory, makeId, assignColorSlots, cleanName,
} from './categories.js';
import { currentMonth, shiftMonth, todayISO, PERIODS, paycheckToMonthly, weeklyAmount, weeklyToMonthly, weekStart } from './totals.js';
import { assertCents } from './money.js';

export const state = {
  incomeCents: 0, // per month (the monthly average when paid biweekly)
  paycheckCents: null, // set = paid every 2 weeks, this much each time
  savingsGoalCents: 0, // set-aside per month
  categories: [],
  expenses: [],
  fixed: [], // fixed monthly expenses (subscriptions, rent, ...)
  incomes: [], // extra (one-off) income
  balances: [], // checking/savings entries
  lastBackupAt: null,
  startDate: null, // "YYYY-MM-DD": when tracking started; nothing monthly counts before it
  savingsTargetCents: 0, // the savings goal shown as a bar on Summary
  // What the Summary tab shows: a week, month or year around `anchor`.
  period: savedPeriod(),
  anchor: todayISO(),
};

// The chosen view (week/month/year) is remembered on this device only.
function savedPeriod() {
  try {
    const p = localStorage.getItem('period');
    return PERIODS.includes(p) ? p : 'month';
  } catch {
    return 'month';
  }
}
export function setPeriod(kind) {
  state.period = kind;
  try { localStorage.setItem('period', kind); } catch { /* private mode: fine */ }
}

/**
 * v16 briefly stored the set-aside per week. Turn it back into the monthly
 * amount, undoing cent rounding ($115.38 a week was $500 a month, not $499.98).
 */
async function monthlySetAside(goal, weekly) {
  if (weekly == null) return goal;
  const whole = Math.round(goal / 100) * 100;
  const monthly = weeklyToMonthly(weekly) === goal && weeklyAmount(whole) === weekly ? whole : goal;
  await db.write({ settings: { put: [{ key: 'savingsGoalCents', value: monthly }], del: ['setAsideWeeklyCents'] } });
  return monthly;
}

export async function load() {
  if (!(await db.getSetting('seeded', false))) {
    await db.write({
      categories: { put: defaultCategories() },
      settings: { put: [{ key: 'seeded', value: true }] },
    });
  }
  const [income, goal, lastBackupAt, oldScanKey, stored, expenses, fixed, incomes, balances, startDate, target, paycheck, setAside] = await Promise.all([
    db.getSetting('incomeCents', 0),
    db.getSetting('savingsGoalCents', 0),
    db.getSetting('lastBackupAt', null),
    db.getSetting('anthropicApiKey', ''),
    db.getAll('categories'),
    db.getAll('expenses'),
    db.getAll('fixed'),
    db.getAll('incomes'),
    db.getAll('balances'),
    db.getSetting('startDate', null),
    db.getSetting('savingsTargetCents', 0),
    db.getSetting('paycheckCents', null),
    db.getSetting('setAsideWeeklyCents', null),
  ]);
  // Categories saved before colours existed get one now (once).
  const categories = assignColorSlots(stored);
  const missingColor = categories.filter((c) => c !== stored.find((o) => o.id === c.id));
  if (missingColor.length) await db.write({ categories: { put: missingColor } });

  // Receipt scanning was removed: forget any saved API key and receipt photos.
  const withPhotos = expenses.filter((e) => 'receipt' in e);
  if (oldScanKey || withPhotos.length) {
    for (const e of withPhotos) delete e.receipt;
    await db.write({ settings: { del: ['anthropicApiKey'] }, expenses: { put: withPhotos } });
  }

  state.incomeCents = income;
  state.paycheckCents = paycheck;
  state.savingsGoalCents = await monthlySetAside(goal, setAside);
  state.lastBackupAt = lastBackupAt;
  state.categories = categories;
  state.expenses = expenses;
  state.fixed = fixed.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  state.incomes = incomes;
  state.balances = balances.sort((a, b) => b.date.localeCompare(a.date));
  state.savingsTargetCents = target;

  // Tracking start: first time, use the earliest thing entered (or today), and keep it.
  // It's always a Sunday, so the first week counts in full.
  if (startDate) {
    state.startDate = weekStart(startDate);
    if (state.startDate !== startDate) await db.setSetting('startDate', state.startDate);
  } else {
    const dates = [...expenses, ...incomes, ...balances].map((x) => x.date).filter(Boolean).sort();
    state.startDate = weekStart(dates[0] && dates[0] < todayISO() ? dates[0] : todayISO());
    await db.setSetting('startDate', state.startDate);
  }
}

export async function setStartDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso ?? '')) throw new Error('Pick a date.');
  if (iso > todayISO()) throw new Error('The start date can’t be in the future.');
  const sunday = weekStart(iso); // whole weeks only
  await db.setSetting('startDate', sunday);
  state.startDate = sunday;
}

export async function setSavingsTarget(cents) {
  assertCents(cents);
  if (cents < 0) throw new Error('The goal can’t be negative.');
  await db.setSetting('savingsTargetCents', cents);
  state.savingsTargetCents = cents;
}

export async function setIncome(cents) {
  assertCents(cents);
  if (cents < state.savingsGoalCents) throw new Error('Income can’t be less than your set-aside. Lower the set-aside first.');
  await db.write({ settings: { put: [{ key: 'incomeCents', value: cents }], del: ['paycheckCents'] } });
  state.incomeCents = cents;
  state.paycheckCents = null;
}

/** Paid every 2 weeks. Also keeps the monthly average, used for the forecast. */
export async function setPaycheck(cents) {
  assertCents(cents);
  const monthly = paycheckToMonthly(cents);
  if (monthly < state.savingsGoalCents) throw new Error('That’s less than your set-aside. Lower the set-aside first.');
  await db.write({ settings: { put: [{ key: 'incomeCents', value: monthly }, { key: 'paycheckCents', value: cents }] } });
  state.incomeCents = monthly;
  state.paycheckCents = cents;
}

/** Amount put aside every month. */
export async function setSetAside(cents) {
  assertCents(cents);
  if (cents < 0) throw new Error('The set-aside can’t be negative.');
  if (cents > state.incomeCents) throw new Error('The set-aside can’t be more than your income.');
  await db.setSetting('savingsGoalCents', cents);
  state.savingsGoalCents = cents;
}

/** fields from validateExpense(); id present = edit, absent = new. */
export async function saveExpense(fields, id) {
  const existing = id && state.expenses.find((e) => e.id === id);
  const now = new Date().toISOString();
  const expense = existing
    ? { ...existing, ...fields, updatedAt: now }
    : { id: makeId(), ...fields, createdAt: now, updatedAt: now };
  await db.write({ expenses: { put: [expense] } });
  await load();
  return expense;
}

export async function deleteExpense(id) {
  await db.write({ expenses: { del: [id] } });
  await load();
}

async function saveCategories(next, extra = {}) {
  await db.write({ categories: { put: next }, ...extra });
  await load();
}

/** Adds a category and returns it (so a form can select it right away). */
export async function addCat(name) {
  await saveCategories(addCategory(state.categories, name));
  const clean = cleanName(name).toLowerCase();
  return state.categories.find((c) => c.name.toLowerCase() === clean);
}
export const renameCat = (id, name) => saveCategories(renameCategory(state.categories, id, name));
export const moveCat = (id, delta) => saveCategories(moveCategory(state.categories, id, delta));

export async function deleteCat(id, reassignToId) {
  const result = deleteCategory(state.categories, state.expenses, id, reassignToId, state.fixed, state.incomes);
  // Reassign expenses + fixed items and remove the category atomically.
  await db.write({
    categories: { put: result.categories, del: [id] },
    expenses: { put: result.changed },
    fixed: { put: result.changedFixed },
    incomes: { put: result.changedIncomes },
  });
  await load();
}

// --- fixed monthly expenses ----------------------------------------------

/** fields from validateFixed(); new items start counting in `startMonth` (default: this month). */
export async function saveFixed(fields, id, startMonth = currentMonth()) {
  const existing = id && state.fixed.find((f) => f.id === id);
  const item = existing
    ? { ...existing, ...fields }
    : { id: makeId(), ...fields, startMonth, endMonth: null };
  await db.write({ fixed: { put: [item] } });
  await load();
}

/**
 * Stop a fixed item from this month on. Past months keep it.
 * If it only started this month, there's no history, so it's removed.
 */
export async function stopFixed(id) {
  const item = state.fixed.find((f) => f.id === id);
  if (!item) return;
  const thisMonth = currentMonth();
  if (item.startMonth >= thisMonth) await db.write({ fixed: { del: [id] } });
  else await db.write({ fixed: { put: [{ ...item, endMonth: shiftMonth(thisMonth, -1) }] } });
  await load();
}

/** Remove a fixed item for one month only (e.g. a subscription you didn't pay in November). */
export async function skipFixed(id, month) {
  const item = state.fixed.find((f) => f.id === id);
  if (!item) return;
  const skips = [...new Set([...(item.skips ?? []), month])].sort();
  await db.write({ fixed: { put: [{ ...item, skips }] } });
  await load();
}

export async function unskipFixed(id, month) {
  const item = state.fixed.find((f) => f.id === id);
  if (!item) return;
  await db.write({ fixed: { put: [{ ...item, skips: (item.skips ?? []).filter((m) => m !== month) }] } });
  await load();
}

/** Delete a fixed item from every month, past included. */
export async function deleteFixed(id) {
  await db.write({ fixed: { del: [id] } });
  await load();
}

// --- extra income -----------------------------------------------------------

export async function saveIncome(fields, id) {
  const existing = id && state.incomes.find((i) => i.id === id);
  const now = new Date().toISOString();
  const item = existing
    ? { ...existing, ...fields, updatedAt: now }
    : { id: makeId(), ...fields, createdAt: now, updatedAt: now };
  await db.write({ incomes: { put: [item] } });
  await load();
}

/**
 * Save from the Transactions table. kind: 'expenses' | 'incomes'. `old` ({ kind, id })
 * is the entry being edited; if its kind changed it moves over in one transaction.
 */
export async function saveTransaction(kind, fields, old) {
  if (!old || old.kind === kind) return kind === 'expenses' ? saveExpense(fields, old?.id) : saveIncome(fields, old?.id);
  const existing = state[old.kind].find((x) => x.id === old.id);
  if (!existing) throw new Error('That entry no longer exists.');
  await db.write({ [old.kind]: { del: [old.id] }, [kind]: { put: [{ ...existing, ...fields, updatedAt: new Date().toISOString() }] } });
  await load();
}

/** Change parts of a recurring bill (amount, first month) and nothing else. */
export async function updateFixed(id, changes) {
  const item = state.fixed.find((f) => f.id === id);
  if (!item) throw new Error('That bill no longer exists.');
  await db.write({ fixed: { put: [{ ...item, ...changes }] } });
  await load();
}

export async function deleteIncome(id) {
  await db.write({ incomes: { del: [id] } });
  await load();
}

// --- balances ---------------------------------------------------------------

/** One entry per date: saving a date that already has one replaces it. */
export async function saveBalance(fields, id) {
  const sameDate = state.balances.find((b) => b.date === fields.date && b.id !== id);
  const item = { id: id ?? sameDate?.id ?? makeId(), ...fields, updatedAt: new Date().toISOString() };
  await db.write({ balances: { put: [item], del: sameDate && id ? [sameDate.id] : [] } });
  await load();
}

export async function deleteBalance(id) {
  await db.write({ balances: { del: [id] } });
  await load();
}

// --- backup ---------------------------------------------------------------

/** Plain copy of everything a backup contains. */
export function snapshot() {
  const { incomeCents, paycheckCents, savingsGoalCents, categories, expenses, fixed, incomes, balances, startDate, savingsTargetCents } = state;
  return { incomeCents, paycheckCents, savingsGoalCents, categories, expenses, fixed, incomes, balances, startDate, savingsTargetCents };
}

export async function markBackedUp() {
  const at = new Date().toISOString();
  await db.setSetting('lastBackupAt', at);
  state.lastBackupAt = at;
}

/**
 * Replace all budget data with a validated backup (from parseBackup), in one
 * transaction. Other settings are left alone.
 */
export async function replaceAll(data) {
  await db.write({
    settings: { put: [
      { key: 'incomeCents', value: data.incomeCents },
      { key: 'paycheckCents', value: data.paycheckCents ?? null },
      { key: 'savingsGoalCents', value: data.savingsGoalCents },
      { key: 'seeded', value: true },
      ...(data.startDate ? [{ key: 'startDate', value: data.startDate }] : []),
      { key: 'savingsTargetCents', value: data.savingsTargetCents ?? 0 },
    ] },
    categories: { clear: true, put: data.categories },
    expenses: { clear: true, put: data.expenses },
    fixed: { clear: true, put: data.fixed },
    incomes: { clear: true, put: data.incomes },
    balances: { clear: true, put: data.balances },
  });
  await load();
}

// --- deleting entries -----------------------------------------------------------

/**
 * Permanently delete the given entries in one transaction.
 * sel: { expenses: [id], incomes: [id], balances: [id] }
 */
export async function deleteEntries({ expenses = [], incomes = [], balances = [] }) {
  await db.write({ expenses: { del: expenses }, incomes: { del: incomes }, balances: { del: balances } });
  await load();
}
