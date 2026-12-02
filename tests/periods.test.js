// Week / month / year views, extra income, and skipping a fixed expense for one month.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  periodRange, periodSummary, monthSummary, shiftPeriod, isCurrentPeriod, periodLabel, monthSlices, prorate,
  weekStart, defaultDateIn,
} from '../js/totals.js';
import { defaultCategories } from '../js/categories.js';
import { validateIncome } from '../js/expenses.js';

const cats = defaultCategories();
const exp = (date, amountCents, categoryId = 'cat-groceries') => ({ id: `${date}-${amountCents}`, date, amountCents, categoryId });
const inc = (date, amountCents) => ({ id: `i-${date}`, date, amountCents, description: 'Extra' });
const base = { incomeCents: 310000, savingsGoalCents: 0, categories: cats, expenses: [], fixed: [], incomes: [] };

test('weeks run Sunday to Saturday, across month and year ends', () => {
  assert.equal(weekStart('2026-12-03'), '2026-11-29'); // Thursday -> Sunday
  assert.deepEqual(periodRange('week', '2026-12-31'), { kind: 'week', start: '2026-12-27', end: '2027-01-02' });
  assert.deepEqual(periodRange('year', '2026-06-15'), { kind: 'year', start: '2026-01-01', end: '2026-12-31' });
  assert.equal(periodRange('month', '2028-02-10').end, '2028-02-29');
});

test('shifting periods, and landing on today in the current period', () => {
  const today = new Date(2026, 11, 3); // Dec 3 2026
  assert.equal(shiftPeriod('week', '2026-11-26', 1, today), '2026-12-03'); // next week is this week -> today
  assert.equal(shiftPeriod('week', '2026-12-03', -1, today), '2026-11-26');
  assert.equal(shiftPeriod('month', '2026-12-03', -1, today), '2026-11-01');
  assert.equal(shiftPeriod('month', '2026-11-01', 1, today), '2026-12-03');
  assert.equal(shiftPeriod('year', '2026-12-03', 1, today), '2027-12-01');
  assert.ok(isCurrentPeriod('week', '2026-11-29', today));
  assert.ok(!isCurrentPeriod('week', '2026-11-28', today));
});

test('labels', () => {
  assert.equal(periodLabel(periodRange('week', '2026-12-03')), 'Nov 29 – Dec 5, 2026');
  assert.equal(periodLabel(periodRange('week', '2026-12-31')), 'Dec 27, 2026 – Jan 2, 2027');
  assert.equal(periodLabel(periodRange('year', '2026-03-01')), '2026');
});

test('monthly amounts: whole months exact, part months by days', () => {
  assert.deepEqual(monthSlices('2026-11-29', '2026-12-05'), [
    { month: '2026-11', covered: 2, dim: 30 },
    { month: '2026-12', covered: 5, dim: 31 },
  ]);
  assert.equal(prorate(310000, { covered: 31, dim: 31 }), 310000);
  assert.equal(prorate(310000, { covered: 7, dim: 31 }), 70000);
});

test('week view: income and fixed prorated by day; dated items counted exactly', () => {
  const s = periodSummary({
    ...base, kind: 'week', anchor: '2026-12-09', // Dec 6-12, all in December (31 days)
    expenses: [exp('2026-12-06', 1000), exp('2026-12-12', 500), exp('2026-12-13', 9999)],
    incomes: [inc('2026-12-08', 20000), inc('2026-12-20', 50000)],
    fixed: [{ id: 'rent', name: 'Rent', amountCents: 155000, categoryId: 'cat-utilities', startMonth: '2026-01' }],
  });
  assert.equal(s.baseIncome, 70000); // 310000 * 7/31
  assert.equal(s.extraIncomeTotal, 20000);
  assert.equal(s.income, 90000);
  assert.equal(s.variableTotal, 1500); // Dec 13 is next week
  assert.equal(s.fixedTotal, 35000); // 155000 * 7/31
  assert.equal(s.fixedItems[0].periodCents, 35000);
  assert.equal(s.remaining, 90000 - 36500);
  assert.equal(s.prorated, true);
});

test('year view: 12 months of income; fixed counted per active month', () => {
  const s = periodSummary({
    ...base, kind: 'year', anchor: '2026-05-01', savingsGoalCents: 50000,
    fixed: [
      { id: 'a', name: 'Gym', amountCents: 4000, categoryId: 'cat-other', startMonth: '2026-03', endMonth: '2026-08' },
      { id: 'b', name: 'Netflix', amountCents: 1549, categoryId: 'cat-other', startMonth: '2025-01', skips: ['2026-02', '2025-12'] },
    ],
    incomes: [inc('2026-04-15', 120000), inc('2027-01-01', 1)],
  });
  assert.equal(s.baseIncome, 310000 * 12);
  assert.equal(s.income, 310000 * 12 + 120000);
  assert.equal(s.savingsGoal, 50000 * 12);
  assert.equal(s.fixedItems.find((f) => f.id === 'a').periodCents, 4000 * 6);
  assert.equal(s.fixedItems.find((f) => f.id === 'b').periodCents, 1549 * 11); // Feb 2026 skipped
  assert.equal(s.prorated, false);
});

test('skipping a fixed expense for one month removes only that month', () => {
  const netflix = { id: 'n', name: 'Netflix', amountCents: 1549, categoryId: 'cat-other', startMonth: '2026-01', skips: ['2026-11'] };
  const nov = monthSummary({ ...base, fixed: [netflix], month: '2026-11' });
  const dec = monthSummary({ ...base, fixed: [netflix], month: '2026-12' });
  assert.equal(nov.fixedTotal, 0);
  assert.deepEqual(nov.fixedSkipped.map((f) => f.id), ['n']); // still listed, as skipped
  assert.equal(dec.fixedTotal, 1549);
  assert.deepEqual(dec.fixedSkipped, []);
  // A skip outside its active months is ignored.
  const before = monthSummary({ ...base, fixed: [{ ...netflix, skips: ['2025-06'] }], month: '2025-06' });
  assert.deepEqual(before.fixedSkipped, []);
});

test('extra income adds to the month and its left-to-spend', () => {
  const s = monthSummary({ ...base, incomes: [inc('2026-11-30', 25050), inc('2026-12-01', 99)], expenses: [exp('2026-11-02', 300000)], month: '2026-11' });
  assert.equal(s.income, 335050);
  assert.equal(s.remaining, 35050);
  assert.deepEqual(s.extraIncomes.map((i) => i.date), ['2026-11-30']);
});

test('default date for a new entry follows the period on screen', () => {
  const today = new Date(2026, 11, 3);
  assert.equal(defaultDateIn('2026-11-29', '2026-12-05', today), '2026-12-03');
  assert.equal(defaultDateIn('2026-11-01', '2026-11-30', today), '2026-11-30');
  assert.equal(defaultDateIn('2027-01-01', '2027-12-31', today), '2027-01-01');
});

test('validateIncome', () => {
  assert.deepEqual(validateIncome({ amount: '1,200.5', description: ' Bonus ', date: '2026-12-01', note: '' }).income,
    { amountCents: 120050, description: 'Bonus', date: '2026-12-01', note: '' });
  assert.deepEqual(Object.keys(validateIncome({ amount: '0', description: '', date: 'x' }).errors).sort(), ['amount', 'date', 'description']);
});
