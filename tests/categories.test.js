import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  alphabetical, assignColorSlots, nextColorSlot, COLOR_SLOTS,
  defaultCategories, addCategory, renameCategory, moveCategory, deleteCategory, usageCount,
} from '../js/categories.js';
import { monthSummary } from '../js/totals.js';
import { validateExpense, validateFixed } from '../js/expenses.js';

const month = '2026-11';
const sampleExpenses = () => [
  { id: 'a', date: '2026-11-01', amountCents: 1000, categoryId: 'cat-fuel' },
  { id: 'b', date: '2026-11-05', amountCents: 250, categoryId: 'cat-fuel' },
  { id: 'c', date: '2026-11-06', amountCents: 4000, categoryId: 'cat-dining' },
  { id: 'd', date: '2026-10-30', amountCents: 999, categoryId: 'cat-fuel' },
];
const totalFor = (categories, expenses, id) =>
  monthSummary({ incomeCents: 0, categories, expenses, month }).byCategory.find((b) => b.category.id === id)?.total;

test('defaults ship in order', () => {
  assert.deepEqual(defaultCategories().map((c) => c.name), ['Groceries', 'Fuel', 'Dining', 'Utilities', 'Shopping', 'Other']);
});

test('rename keeps existing expenses and totals attached', () => {
  const cats = defaultCategories();
  const expenses = sampleExpenses();
  const renamed = renameCategory(cats, 'cat-fuel', '  Gas  ');
  assert.equal(renamed.find((c) => c.id === 'cat-fuel').name, 'Gas');
  assert.equal(totalFor(renamed, expenses, 'cat-fuel'), 1250);
  const s = monthSummary({ incomeCents: 0, categories: renamed, expenses, month });
  assert.equal(s.byCategory.find((b) => b.category.name === 'Gas').total, 1250);
});

test('rename rejects empty and duplicate names (case-insensitive)', () => {
  const cats = defaultCategories();
  assert.throws(() => renameCategory(cats, 'cat-fuel', '   '), /empty/);
  assert.throws(() => renameCategory(cats, 'cat-fuel', 'dining'), /already exists/);
  // changing only the case of its own name is fine
  assert.equal(renameCategory(cats, 'cat-fuel', 'FUEL').find((c) => c.id === 'cat-fuel').name, 'FUEL');
});

test('add appends at the end and rejects duplicates', () => {
  const cats = addCategory(defaultCategories(), ' Kids ', 'cat-kids');
  assert.equal(cats.at(-1).name, 'Kids');
  assert.equal(cats.at(-1).order, cats.length - 1);
  assert.throws(() => addCategory(cats, 'kids'), /already exists/);
});

test('delete an unused category needs no reassignment', () => {
  const { categories, changed } = deleteCategory(defaultCategories(), sampleExpenses(), 'cat-shopping');
  assert.equal(categories.some((c) => c.id === 'cat-shopping'), false);
  assert.equal(changed.length, 0);
  assert.deepEqual(categories.map((c) => c.order), [0, 1, 2, 3, 4]);
});

test('delete an in-use category requires a valid target', () => {
  const cats = defaultCategories();
  const expenses = sampleExpenses();
  assert.throws(() => deleteCategory(cats, expenses, 'cat-fuel'), /move its expenses/);
  assert.throws(() => deleteCategory(cats, expenses, 'cat-fuel', 'cat-fuel'), /move its expenses/);
  assert.throws(() => deleteCategory(cats, expenses, 'cat-fuel', 'cat-nope'), /move its expenses/);
});

test('delete with reassignment moves every expense (all months) and keeps totals', () => {
  const cats = defaultCategories();
  const expenses = sampleExpenses();
  const before = monthSummary({ incomeCents: 0, categories: cats, expenses, month });
  const result = deleteCategory(cats, expenses, 'cat-fuel', 'cat-other');

  assert.equal(result.changed.length, 3); // includes the October one
  assert.equal(usageCount(result.expenses, 'cat-fuel'), 0);
  assert.equal(totalFor(result.categories, result.expenses, 'cat-other'), 1250);
  const after = monthSummary({ incomeCents: 0, categories: result.categories, expenses: result.expenses, month });
  assert.equal(after.totalSpent, before.totalSpent);
  assert.equal(after.uncategorized.total, 0);
  // original arrays untouched
  assert.equal(expenses[0].categoryId, 'cat-fuel');
});

test('cannot delete the last category', () => {
  assert.throws(() => deleteCategory([{ id: 'x', name: 'X', order: 0 }], [], 'x'), /at least one/);
});

test('reorder moves up/down and ignores out-of-range moves', () => {
  const cats = defaultCategories();
  const up = moveCategory(cats, 'cat-fuel', -1);
  assert.deepEqual(up.slice(0, 2).map((c) => c.id), ['cat-fuel', 'cat-groceries']);
  assert.deepEqual(up.map((c) => c.order), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(moveCategory(cats, 'cat-groceries', -1).map((c) => c.id), cats.map((c) => c.id));
  assert.deepEqual(moveCategory(cats, 'cat-other', 1).map((c) => c.id), cats.map((c) => c.id));
});

test('validateExpense converts to cents and reports errors', () => {
  const cats = defaultCategories();
  const ok = validateExpense({ amount: '4.99', description: ' Coffee ', date: '2026-11-12', categoryId: 'cat-dining', note: '' }, cats);
  assert.deepEqual(ok.expense, { amountCents: 499, description: 'Coffee', date: '2026-11-12', categoryId: 'cat-dining', note: '' });

  const bad = validateExpense({ amount: '0', description: '', date: '2026-02-30', categoryId: 'nope' }, cats);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['amount', 'categoryId', 'date', 'description']);
});

test('drop-down order is alphabetical, case-insensitive; saved order untouched', () => {
  const cats = addCategory(defaultCategories(), 'auto repair', 'cat-auto');
  assert.deepEqual(alphabetical(cats).map((c) => c.name), ['auto repair', 'Dining', 'Fuel', 'Groceries', 'Other', 'Shopping', 'Utilities']);
  assert.equal(cats[0].name, 'Groceries');
});

test('colours: each category keeps its own; freed slots are reused; overflow is grey', () => {
  let cats = defaultCategories();
  assert.deepEqual(cats.map((c) => c.colorSlot), [0, 1, 2, 3, 4, 5]);
  cats = addCategory(cats, 'Kids', 'k');
  assert.equal(cats.find((c) => c.id === 'k').colorSlot, 6);
  // reordering doesn't repaint
  const moved = moveCategory(cats, 'k', -3);
  assert.equal(moved.find((c) => c.id === 'k').colorSlot, 6);
  assert.equal(moved.find((c) => c.id === 'cat-fuel').colorSlot, 1);
  // deleting frees a slot for the next new category
  cats = deleteCategory(cats, [], 'cat-fuel').categories;
  cats = addCategory(cats, 'Pets', 'p');
  assert.equal(cats.find((c) => c.id === 'p').colorSlot, 1);
  cats = addCategory(cats, 'Gifts', 'g');
  assert.equal(cats.find((c) => c.id === 'g').colorSlot, 7);
  cats = addCategory(cats, 'Travel', 't');
  assert.equal(cats.find((c) => c.id === 't').colorSlot, -1);
  assert.equal(nextColorSlot(cats), -1);
  assert.equal(COLOR_SLOTS, 8);
});

test('assignColorSlots fills in colours for old data without changing existing ones', () => {
  const old = [
    { id: 'a', name: 'A', order: 0 },
    { id: 'b', name: 'B', order: 1, colorSlot: 0 },
    { id: 'c', name: 'C', order: 2 },
  ];
  assert.deepEqual(assignColorSlots(old).map((c) => [c.id, c.colorSlot]), [['a', 1], ['b', 0], ['c', 2]]);
});

test('deleting a category also reassigns fixed monthly items', () => {
  const fixed = [{ id: 'f1', name: 'Spotify', amountCents: 1199, categoryId: 'cat-shopping', startMonth: '2026-11', endMonth: null }];
  assert.equal(usageCount([], 'cat-shopping', fixed), 1);
  assert.throws(() => deleteCategory(defaultCategories(), [], 'cat-shopping', null, fixed), /move its expenses/);
  const r = deleteCategory(defaultCategories(), [], 'cat-shopping', 'cat-other', fixed);
  assert.deepEqual(r.changedFixed.map((f) => f.categoryId), ['cat-other']);
});

test('validateFixed', () => {
  const ok = validateFixed({ name: ' Rent ', amount: '1,450', categoryId: 'cat-utilities' }, defaultCategories());
  assert.deepEqual(ok.fixed, { name: 'Rent', amountCents: 145000, categoryId: 'cat-utilities' });
  assert.deepEqual(Object.keys(validateFixed({ name: '', amount: '-1', categoryId: 'x' }, defaultCategories()).errors).sort(), ['amount', 'categoryId', 'name']);
});

test('deleting a category also moves refunds that point at it', () => {
  const incomes = [{ id: 'r', amountCents: 500, description: 'Return', date: '2026-12-01', categoryId: 'cat-shopping' }];
  assert.equal(usageCount([], 'cat-shopping', [], incomes), 1);
  assert.throws(() => deleteCategory(defaultCategories(), [], 'cat-shopping', null, [], incomes), /move its expenses/);
  const r = deleteCategory(defaultCategories(), [], 'cat-shopping', 'cat-other', [], incomes);
  assert.deepEqual(r.changedIncomes.map((i) => i.categoryId), ['cat-other']);
});
