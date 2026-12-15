// Week / month / year views, extra income, and skipping a fixed expense for one month.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  periodRange, periodSummary, monthSummary, shiftPeriod, isCurrentPeriod, periodLabel, monthSlices, prorate,
  weekStart, defaultDateIn, weeklyAmount,
} from '../js/totals.js';
import { defaultCategories } from '../js/categories.js';
import { validateIncome } from '../js/expenses.js';
import { savedBetween, savingsProgress } from '../js/totals.js';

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

test('week view: monthly amounts are one steady weekly figure (× 12 ÷ 52); dated items exact', () => {
  const s = periodSummary({
    ...base, kind: 'week', anchor: '2026-12-09', // Dec 6-12
    savingsGoalCents: 52000,
    expenses: [exp('2026-12-06', 1000), exp('2026-12-12', 500), exp('2026-12-13', 9999)],
    incomes: [inc('2026-12-08', 20000), inc('2026-12-20', 50000)],
    fixed: [{ id: 'mortgage', name: 'Mortgage', amountCents: 260000, categoryId: 'cat-utilities', startMonth: '2026-01' }],
  });
  assert.equal(s.baseIncome, 71538); // 310000 * 12 / 52
  assert.equal(s.savingsGoal, 12000); // 52000 * 12 / 52
  assert.equal(s.extraIncomeTotal, 20000);
  assert.equal(s.income, 91538);
  assert.equal(s.variableTotal, 1500); // Dec 13 is next week
  assert.equal(s.fixedTotal, 60000); // 260000 * 12 / 52
  assert.equal(s.fixedItems.length, 1);
  assert.equal(s.weekly, true);
});

test('a week spanning two months shows the SAME weekly amount, once (no month split)', () => {
  const mortgage = { id: 'm', name: 'Mortgage', amountCents: 260000, categoryId: 'cat-utilities', startMonth: '2026-01' };
  const across = periodSummary({ ...base, kind: 'week', anchor: '2026-12-01', fixed: [mortgage] }); // Nov 29 - Dec 5
  const inside = periodSummary({ ...base, kind: 'week', anchor: '2026-12-09', fixed: [mortgage] }); // Dec 6 - 12
  assert.deepEqual(across.fixedItems.map((f) => [f.id, f.periodCents]), [['m', 60000]]);
  assert.equal(across.fixedTotal, inside.fixedTotal);
  assert.equal(across.baseIncome, inside.baseIncome);
  assert.equal(across.fixedByCategory.length, 1);
  assert.equal(across.fixedByCategory[0].items.length, 1);
});

test('a week belongs to the month holding most of its days (start, stop, skipped months)', () => {
  // Nov 29 - Dec 5: 2 days in November, 5 in December -> December.
  const week = (f) => periodSummary({ ...base, kind: 'week', anchor: '2026-12-01', fixed: [f] }).fixedTotal;
  const f = { id: 'x', name: 'Gym', amountCents: 5200, categoryId: 'cat-other', startMonth: '2026-01' };
  assert.equal(week(f), 1200);
  assert.equal(week({ ...f, skips: ['2026-12'] }), 0); // removed for December
  assert.equal(week({ ...f, skips: ['2026-11'] }), 1200); // November skip doesn't matter
  assert.equal(week({ ...f, endMonth: '2026-11' }), 0); // stopped after November
  assert.equal(week({ ...f, startMonth: '2026-12' }), 1200); // starts in December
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
    { amountCents: 120050, description: 'Bonus', date: '2026-12-01', note: '', categoryId: null });
  assert.deepEqual(Object.keys(validateIncome({ amount: '0', description: '', date: 'x' }).errors).sort(), ['amount', 'date', 'description']);
});

test('weeklyAmount: monthly × 12 ÷ 52, in whole cents', () => {
  assert.equal(weeklyAmount(260000), 60000);
  assert.equal(weeklyAmount(150000), 34615); // 34615.38...
  assert.equal(weeklyAmount(0), 0);
});

test('income with a category is a refund: it lowers that category, not adds to income', () => {
  const s = monthSummary({
    ...base, month: '2026-12',
    expenses: [exp('2026-12-02', 12000, 'cat-groceries'), exp('2026-12-03', 5000, 'cat-dining')],
    incomes: [
      { id: 'r', amountCents: 2500, description: 'Returned milk', date: '2026-12-04', categoryId: 'cat-groceries' },
      inc('2026-12-05', 10000),
    ],
  });
  assert.equal(s.byCategory.find((b) => b.category.id === 'cat-groceries').total, 9500);
  assert.equal(s.byCategory.find((b) => b.category.id === 'cat-groceries').refunded, 2500);
  assert.equal(s.variableTotal, 14500); // 17000 spent - 2500 refunded
  assert.equal(s.refundTotal, 2500);
  assert.equal(s.extraIncomeTotal, 10000); // the refund is not income
  assert.equal(s.income, 310000 + 10000);
  assert.equal(s.remaining, 320000 - 14500);
  assert.equal(validateIncome({ amount: '25', description: 'Return', date: '2026-12-04', categoryId: 'nope' }, cats).errors.categoryId, 'Pick a category');
  assert.equal(validateIncome({ amount: '25', description: 'Return', date: '2026-12-04', categoryId: 'cat-dining' }, cats).income.categoryId, 'cat-dining');
});

test('before tracking started, monthly income, set-aside and fixed bills do not count', () => {
  const data = {
    ...base, savingsGoalCents: 50000, startDate: '2026-11-15',
    fixed: [{ id: 'm', name: 'Mortgage', amountCents: 260000, categoryId: 'cat-utilities', startMonth: '2026-01' }],
  };
  const oct = monthSummary({ ...data, month: '2026-10' });
  assert.equal(oct.income, 0);
  assert.equal(oct.fixedTotal, 0);
  assert.equal(oct.savingsGoal, 0);
  assert.equal(oct.beforeStart, true);
  const nov = monthSummary({ ...data, month: '2026-11' }); // the start month counts in full
  assert.equal(nov.income, 310000);
  assert.equal(nov.fixedTotal, 260000);
  assert.equal(nov.beforeStart, false);
  const weekBefore = periodSummary({ ...data, kind: 'week', anchor: '2026-11-10' }); // Nov 8-14
  assert.equal(weekBefore.income, 0);
  assert.equal(weekBefore.fixedTotal, 0);
  const weekOf = periodSummary({ ...data, kind: 'week', anchor: '2026-11-15' }); // Nov 15-21
  assert.equal(weekOf.fixedTotal, 60000);
  const year = periodSummary({ ...data, kind: 'year', anchor: '2026-06-01' });
  assert.equal(year.income, 310000 * 2); // Nov + Dec only
});

test('running savings: income minus spending, day by day, since tracking started', () => {
  const data = {
    incomeCents: 310000, // 100.00 a day in December
    fixed: [{ id: 'm', name: 'Mortgage', amountCents: 155000, categoryId: 'cat-utilities', startMonth: '2026-01' }], // 50.00 a day
    expenses: [exp('2026-12-02', 3000), exp('2026-12-20', 999999)],
    incomes: [inc('2026-12-03', 2000), { id: 'r', amountCents: 500, description: 'Refund', date: '2026-12-04', categoryId: 'cat-groceries' }],
  };
  // Dec 1-10: 10 days x (100 - 50) = 500.00, - 30.00 spent + 20.00 extra + 5.00 refund = 495.00
  assert.equal(savedBetween({ from: '2026-12-01', to: '2026-12-10', ...data }), 49500);
  const p = savingsProgress({ startDate: '2026-12-01', today: '2026-12-10', ...data });
  assert.equal(p.saved, 49500);
  assert.equal(p.thisWeek, 25000); // week of Dec 6-10: 5 days x 50.00, nothing else
  // Overspending pulls the running total down.
  assert.ok(savingsProgress({ startDate: '2026-12-01', today: '2026-12-20', ...data }).saved < 0);
  assert.deepEqual(savingsProgress({ startDate: '2026-12-11', today: '2026-12-10', ...data }), { saved: 0, thisWeek: 0 });
});
