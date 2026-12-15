// Pure category logic. Expenses reference categories by id, so a rename
// never touches expenses; a delete must reassign them first.

const sorted = (categories) => [...categories].sort((a, b) => a.order - b.order);
const renumber = (list) => list.map((c, i) => (c.order === i ? c : { ...c, order: i }));

export const DEFAULT_CATEGORY_NAMES = ['Groceries', 'Fuel', 'Dining', 'Utilities', 'Shopping', 'Other'];

export function makeId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  // randomUUID needs a secure context; plain-http LAN testing falls back here.
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

/** Number of distinct category colours. Beyond this, categories are neutral grey (slot -1). */
export const COLOR_SLOTS = 8;

export function defaultCategories() {
  return DEFAULT_CATEGORY_NAMES.map((name, i) => ({ id: `cat-${name.toLowerCase()}`, name, order: i, colorSlot: i }));
}

/** First colour slot not used by any category, or -1 (grey) when all are taken. */
export function nextColorSlot(categories) {
  const used = new Set(categories.map((c) => c.colorSlot));
  for (let i = 0; i < COLOR_SLOTS; i++) if (!used.has(i)) return i;
  return -1;
}

/**
 * Give a colour to any category that lacks one (data from before colours existed).
 * Existing colours never change, so a category keeps its colour forever.
 */
export function assignColorSlots(categories) {
  const out = [];
  for (const c of sorted(categories)) {
    out.push(Number.isInteger(c.colorSlot) ? c : { ...c, colorSlot: nextColorSlot([...categories, ...out]) });
  }
  return out;
}

/** Copy sorted A–Z (for drop-downs). The saved order is untouched. */
export function alphabetical(categories) {
  return [...categories].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
}

export function cleanName(name) {
  return String(name ?? '').trim().replace(/\s+/g, ' ');
}


function checkName(categories, name, exceptId) {
  if (!name) throw new Error('Category name can’t be empty.');
  if (name.length > 40) throw new Error('Keep category names under 40 characters.');
  const clash = categories.find((c) => c.id !== exceptId && c.name.toLowerCase() === name.toLowerCase());
  if (clash) throw new Error(`“${clash.name}” already exists.`);
}

export function addCategory(categories, rawName, id = makeId()) {
  const name = cleanName(rawName);
  checkName(categories, name);
  return renumber([...sorted(categories), { id, name, order: categories.length, colorSlot: nextColorSlot(categories) }]);
}

export function renameCategory(categories, id, rawName) {
  if (!categories.some((c) => c.id === id)) throw new Error('Category not found.');
  const name = cleanName(rawName);
  checkName(categories, name, id);
  return categories.map((c) => (c.id === id ? { ...c, name } : c));
}

/** delta -1 moves up, +1 moves down. Out-of-range moves are no-ops. */
export function moveCategory(categories, id, delta) {
  const list = sorted(categories);
  const i = list.findIndex((c) => c.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= list.length) return renumber(list);
  [list[i], list[j]] = [list[j], list[i]];
  return renumber(list);
}

/** How many expenses (and fixed items, if passed) use a category. */
export function usageCount(expenses, categoryId, fixed = [], incomes = []) {
  return [...expenses, ...fixed, ...incomes].reduce((n, e) => n + (e.categoryId === categoryId ? 1 : 0), 0);
}

/**
 * Delete a category. If any expense or fixed item uses it, reassignToId is required and
 * those expenses move there. Returns new arrays plus the changed expenses
 * (so the caller can persist just those in one transaction).
 */
export function deleteCategory(categories, expenses, id, reassignToId = null, fixed = [], incomes = []) {
  if (!categories.some((c) => c.id === id)) throw new Error('Category not found.');
  if (categories.length <= 1) throw new Error('You need at least one category.');

  const inUse = expenses.filter((e) => e.categoryId === id);
  const fixedInUse = fixed.filter((f) => f.categoryId === id);
  const refundsInUse = incomes.filter((i) => i.categoryId === id);
  if (inUse.length + fixedInUse.length + refundsInUse.length > 0) {
    const validTarget = reassignToId && reassignToId !== id && categories.some((c) => c.id === reassignToId);
    if (!validTarget) throw new Error('Choose another category to move its expenses to.');
  }

  const changed = inUse.map((e) => ({ ...e, categoryId: reassignToId }));
  const changedById = new Map(changed.map((e) => [e.id, e]));
  return {
    categories: renumber(sorted(categories.filter((c) => c.id !== id))),
    expenses: expenses.map((e) => changedById.get(e.id) ?? e),
    changed,
    changedFixed: fixedInUse.map((f) => ({ ...f, categoryId: reassignToId })),
    changedIncomes: refundsInUse.map((i) => ({ ...i, categoryId: reassignToId })),
  };
}
