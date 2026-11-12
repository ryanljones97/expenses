// App state in memory + mutations that persist to IndexedDB.
// Validation lives in the pure modules; this file only wires them to storage.
import * as db from './db.js';
import {
  defaultCategories, addCategory, renameCategory, moveCategory, deleteCategory, makeId, assignColorSlots, cleanName,
} from './categories.js';
import { currentMonth, shiftMonth } from './totals.js';
import { assertCents } from './money.js';

export const state = {
  incomeCents: 0,
  savingsGoalCents: 0,
  categories: [],
  expenses: [],
  fixed: [], // fixed monthly expenses (subscriptions, rent, ...)
  lastBackupAt: null,
  apiKey: '', // Anthropic key for receipt scanning; on this device only, never in backups
  month: currentMonth(),
};

export async function load() {
  if (!(await db.getSetting('seeded', false))) {
    await db.write({
      categories: { put: defaultCategories() },
      settings: { put: [{ key: 'seeded', value: true }] },
    });
  }
  const [income, goal, lastBackupAt, apiKey, stored, expenses, fixed] = await Promise.all([
    db.getSetting('incomeCents', 0),
    db.getSetting('savingsGoalCents', 0),
    db.getSetting('lastBackupAt', null),
    db.getSetting('anthropicApiKey', ''),
    db.getAll('categories'),
    db.getAll('expenses'),
    db.getAll('fixed'),
  ]);
  // Categories saved before colours existed get one now (once).
  const categories = assignColorSlots(stored);
  const missingColor = categories.filter((c) => c !== stored.find((o) => o.id === c.id));
  if (missingColor.length) await db.write({ categories: { put: missingColor } });

  state.incomeCents = income;
  state.savingsGoalCents = goal;
  state.lastBackupAt = lastBackupAt;
  state.apiKey = apiKey;
  state.categories = categories;
  state.expenses = expenses;
  state.fixed = fixed.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
}

export async function setIncome(cents) {
  assertCents(cents);
  if (cents < state.savingsGoalCents) throw new Error('Income can’t be less than your savings goal. Lower the goal first.');
  await db.setSetting('incomeCents', cents);
  state.incomeCents = cents;
}

export async function setSavingsGoal(cents) {
  assertCents(cents);
  if (cents < 0) throw new Error('The goal can’t be negative.');
  if (cents > state.incomeCents) throw new Error('The goal can’t be more than your monthly income.');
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
  const result = deleteCategory(state.categories, state.expenses, id, reassignToId, state.fixed);
  // Reassign expenses + fixed items and remove the category atomically.
  await db.write({
    categories: { put: result.categories, del: [id] },
    expenses: { put: result.changed },
    fixed: { put: result.changedFixed },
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

// --- backup ---------------------------------------------------------------

/** Plain copy of everything a backup contains. */
export function snapshot() {
  const { incomeCents, savingsGoalCents, categories, fixed } = state;
  // Receipt photos stay on the device: they're not part of backups or CSV.
  const expenses = state.expenses.map(({ receipt, ...e }) => e);
  return { incomeCents, savingsGoalCents, categories, expenses, fixed };
}

export async function markBackedUp() {
  const at = new Date().toISOString();
  await db.setSetting('lastBackupAt', at);
  state.lastBackupAt = at;
}

/**
 * Replace all budget data with a validated backup (from parseBackup), in one
 * transaction. Other settings (e.g. the API key) are left alone.
 */
export async function replaceAll(data) {
  await db.write({
    settings: { put: [
      { key: 'incomeCents', value: data.incomeCents },
      { key: 'savingsGoalCents', value: data.savingsGoalCents },
      { key: 'seeded', value: true },
    ] },
    categories: { clear: true, put: data.categories },
    expenses: { clear: true, put: data.expenses },
    fixed: { clear: true, put: data.fixed },
  });
  await load();
}

// --- receipt scanning key ---------------------------------------------------

export async function setApiKey(key) {
  const clean = String(key ?? '').trim();
  if (!clean) throw new Error('Paste your API key first.');
  if (/\s/.test(clean)) throw new Error('That doesn’t look like an API key (it has spaces in it).');
  await db.setSetting('anthropicApiKey', clean);
  state.apiKey = clean;
}

export async function removeApiKey() {
  await db.write({ settings: { del: ['anthropicApiKey'] } });
  state.apiKey = '';
}
