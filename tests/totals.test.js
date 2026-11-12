import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  monthSummary, budgetStatus, shiftMonth, currentMonth, todayISO, isISODate, expensesInMonth,
} from '../js/totals.js';
import { defaultCategories } from '../js/categories.js';
import { parseCents } from '../js/money.js';

const cats = defaultCategories();
let n = 0;
const exp = (date, amountCents, categoryId = 'cat-groceries') => ({ id: `e${++n}`, date, amountCents, categoryId });

test('month boundaries: Jan 31 and Feb 1 land in different months', () => {
  const expenses = [exp('2026-01-31', 1000), exp('2026-02-01', 2500)];
  assert.equal(monthSummary({ incomeCents: 0, categories: cats, expenses, month: '2026-01' }).totalSpent, 1000);
  assert.equal(monthSummary({ incomeCents: 0, categories: cats, expenses, month: '2026-02' }).totalSpent, 2500);
});

test('month boundaries: year rollover Dec 31 / Jan 1', () => {
  const expenses = [exp('2025-12-31', 700), exp('2026-01-01', 300)];
  assert.deepEqual(expensesInMonth(expenses, '2025-12').map((e) => e.amountCents), [700]);
  assert.deepEqual(expensesInMonth(expenses, '2026-01').map((e) => e.amountCents), [300]);
});

test('month boundaries: leap day counts in February', () => {
  const expenses = [exp('2028-02-29', 999), exp('2028-03-01', 1)];
  assert.equal(monthSummary({ incomeCents: 0, categories: cats, expenses, month: '2028-02' }).totalSpent, 999);
});

test('shiftMonth crosses years both ways', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-03', -14), '2025-01');
  assert.equal(shiftMonth('2026-11', 0), '2026-11');
});

test('currentMonth / todayISO use local time, not UTC', () => {
  const lateNight = new Date(2026, 0, 31, 23, 59); // local Jan 31, 11:59pm
  assert.equal(currentMonth(lateNight), '2026-01');
  assert.equal(todayISO(lateNight), '2026-01-31');
});

test('isISODate rejects impossible dates', () => {
  assert.equal(isISODate('2026-02-28'), true);
  assert.equal(isISODate('2028-02-29'), true);
  assert.equal(isISODate('2026-02-29'), false);
  assert.equal(isISODate('2026-13-01'), false);
  assert.equal(isISODate('2026-1-1'), false);
});

test('category totals add up to total spent; empty categories show 0', () => {
  const expenses = [exp('2026-11-02', 1234, 'cat-fuel'), exp('2026-11-03', 66, 'cat-fuel'), exp('2026-11-04', 4500, 'cat-dining')];
  const s = monthSummary({ incomeCents: 500000, categories: cats, expenses, month: '2026-11' });
  const byId = Object.fromEntries(s.byCategory.map((b) => [b.category.id, b.total]));
  assert.equal(byId['cat-fuel'], 1300);
  assert.equal(byId['cat-dining'], 4500);
  assert.equal(byId['cat-groceries'], 0);
  assert.equal(s.byCategory.length, cats.length);
  assert.equal(s.byCategory.reduce((t, b) => t + b.total, 0), s.totalSpent);
  assert.equal(s.remaining, 500000 - 5800);
});

test('rounding: many small entries sum exactly', () => {
  const expenses = Array.from({ length: 10 }, () => exp('2026-11-01', parseCents('0.10')));
  assert.equal(monthSummary({ incomeCents: 100, categories: cats, expenses, month: '2026-11' }).remaining, 0);
});

test('expenses with an unknown category are still counted', () => {
  const expenses = [exp('2026-11-01', 500, 'cat-gone')];
  const s = monthSummary({ incomeCents: 1000, categories: cats, expenses, month: '2026-11' });
  assert.equal(s.uncategorized.total, 500);
  assert.equal(s.totalSpent, 500);
});

test('remaining status thresholds (green / yellow / red)', () => {
  assert.equal(budgetStatus(100000, 20000), 'ok'); // exactly 20% left
  assert.equal(budgetStatus(100000, 19999), 'warn');
  assert.equal(budgetStatus(100000, 0), 'warn');
  assert.equal(budgetStatus(100000, -1), 'over');
  assert.equal(budgetStatus(0, 0), 'ok'); // no income set, nothing spent
  const s = monthSummary({ incomeCents: 1000, categories: cats, expenses: [exp('2026-11-01', 1001)], month: '2026-11' });
  assert.equal(s.remaining, -1);
  assert.equal(s.status, 'over');
});

test('non-integer amounts are rejected', () => {
  assert.throws(() => monthSummary({ incomeCents: 0, categories: cats, expenses: [exp('2026-11-01', 1.5)], month: '2026-11' }));
  assert.throws(() => monthSummary({ incomeCents: 10.5, categories: cats, expenses: [], month: '2026-11' }));
});

const withGoal = (spent) => monthSummary({
  incomeCents: 400000, savingsGoalCents: 50000, categories: cats,
  expenses: spent ? [exp('2026-11-01', spent)] : [], month: '2026-11',
});

test('savings goal: spendable = income - goal; remaining measured against spendable', () => {
  const s = withGoal(290000);
  assert.equal(s.spendable, 350000);
  assert.equal(s.remaining, 60000);
  assert.equal(s.saved, 110000);
  assert.equal(s.savings, 'met');
  assert.equal(s.status, 'warn'); // 60,000 < 20% of 350,000 (70,000)
  assert.equal(withGoal(280000).status, 'ok'); // exactly 70,000 left
});

test('savings goal: dipping into savings vs missing it entirely', () => {
  const dipped = withGoal(370000);
  assert.equal(dipped.remaining, -20000);
  assert.equal(dipped.status, 'over');
  assert.equal(dipped.saved, 30000);
  assert.equal(dipped.savings, 'partial');

  assert.equal(withGoal(400000).savings, 'missed'); // saved exactly 0
  const overIncome = withGoal(400001);
  assert.equal(overIncome.saved, -1);
  assert.equal(overIncome.savings, 'missed');
});

test('savings goal: boundary - spending exactly the spendable amount meets the goal', () => {
  const s = withGoal(350000);
  assert.equal(s.remaining, 0);
  assert.equal(s.savings, 'met');
  assert.equal(s.status, 'warn');
});

test('no savings goal behaves exactly like before', () => {
  const s = monthSummary({ incomeCents: 100000, categories: cats, expenses: [exp('2026-11-01', 100)], month: '2026-11' });
  assert.equal(s.spendable, 100000);
  assert.equal(s.remaining, 99900);
  assert.equal(s.savings, 'none');
});

test('fixed monthly items count in every active month, inclusive at both ends', () => {
  const fixed = [
    { id: 'f1', name: 'Netflix', amountCents: 1599, categoryId: 'cat-other', startMonth: '2026-11', endMonth: null },
    { id: 'f2', name: 'Gym', amountCents: 4000, categoryId: 'cat-other', startMonth: '2026-01', endMonth: '2026-10' },
  ];
  const sum = (month, expenses = []) => monthSummary({ incomeCents: 100000, categories: cats, expenses, fixed, month });
  assert.equal(sum('2025-12').totalSpent, 0); // before either started
  assert.equal(sum('2026-01').totalSpent, 4000); // first month of gym
  assert.equal(sum('2026-10').totalSpent, 4000); // last month of gym
  assert.equal(sum('2026-11').totalSpent, 1599); // gym ended, Netflix started
  assert.equal(sum('2030-06').fixedTotal, 1599); // ongoing
  const s = sum('2026-11', [exp('2026-11-03', 1, 'cat-other')]);
  // Fixed items stay out of the variable (per-category) table...
  assert.equal(s.byCategory.find((b) => b.category.id === 'cat-other').total, 1);
  assert.equal(s.variableTotal, 1);
  // ...and get their own table, grouped by category.
  assert.equal(s.fixedTotal, 1599);
  assert.deepEqual(s.fixedByCategory.map((g) => [g.category.id, g.total, g.items.map((f) => f.name)]), [['cat-other', 1599, ['Netflix']]]);
  // Both count toward total spent and remaining.
  assert.equal(s.totalSpent, 1600);
  assert.equal(s.remaining, 100000 - 1600);
  assert.deepEqual(s.fixedItems.map((f) => f.id), ['f1']);
});

test('fixed table: grouped by category in category order, biggest item first, unknown category last', () => {
  const fixed = [
    { id: 'a', name: 'Spotify', amountCents: 1199, categoryId: 'cat-other', startMonth: '2026-01' },
    { id: 'b', name: 'Netflix', amountCents: 1549, categoryId: 'cat-other', startMonth: '2026-01' },
    { id: 'c', name: 'Rent', amountCents: 145000, categoryId: 'cat-utilities', startMonth: '2026-01' },
    { id: 'd', name: 'Mystery', amountCents: 500, categoryId: 'cat-deleted', startMonth: '2026-01' },
  ];
  const s = monthSummary({ incomeCents: 0, categories: cats, expenses: [], fixed, month: '2026-11' });
  assert.deepEqual(
    s.fixedByCategory.map((g) => [g.category?.name ?? null, g.total, g.items.map((f) => f.name)]),
    [['Utilities', 145000, ['Rent']], ['Other', 2748, ['Netflix', 'Spotify']], [null, 500, ['Mystery']]],
  );
  assert.equal(s.byCategory.reduce((t, b) => t + b.total, 0), 0); // variable table untouched
  assert.equal(s.totalSpent, 145000 + 2748 + 500);
});
