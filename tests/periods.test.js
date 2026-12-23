// Week / month / year views, extra income, and skipping a fixed expense for one month.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  periodRange, periodSummary, monthSummary, shiftPeriod, isCurrentPeriod, periodLabel, monthSlices, prorate,
  weekStart, defaultDateIn, weeklyAmount,
} from '../js/totals.js';
import { defaultCategories } from '../js/categories.js';
import { validateIncome } from '../js/expenses.js';
import { savingsProgress, paycheckToMonthly, uncountedEntries } from '../js/totals.js';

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
    { month: '2026-11', first: 29, covered: 2, dim: 30 },
    { month: '2026-12', first: 1, covered: 5, dim: 31 },
  ]);
  assert.equal(prorate(310000, { covered: 31, dim: 31 }), 310000);
  assert.equal(prorate(310000, { covered: 7, dim: 31 }), 70000);
});

test('week view: steady weekly income; bills and set-aside by days; dated items exact', () => {
  const s = periodSummary({
    ...base, kind: 'week', anchor: '2026-12-09', // Dec 6-12
    savingsGoalCents: 31000,
    expenses: [exp('2026-12-06', 1000), exp('2026-12-12', 500), exp('2026-12-13', 9999)],
    incomes: [inc('2026-12-08', 20000), inc('2026-12-20', 50000)],
    fixed: [{ id: 'mortgage', name: 'Mortgage', amountCents: 260000, categoryId: 'cat-utilities', startMonth: '2026-01' }],
  });
  assert.equal(s.baseIncome, 71538); // 310000 * 12 / 52
  assert.equal(s.savingsGoal, 7000); // 31000 * 7 / 31
  assert.equal(s.extraIncomeTotal, 20000);
  assert.equal(s.income, 91538);
  assert.equal(s.variableTotal, 1500); // Dec 13 is next week
  assert.equal(s.fixedTotal, 58710); // 260000 * 7 / 31, running total rounding
  assert.equal(s.fixedItems.length, 1);
  assert.equal(s.weekly, true);
});

test('a week across two months: one row, with each month paying for its own days', () => {
  const mortgage = { id: 'm', name: 'Mortgage', amountCents: 260000, categoryId: 'cat-utilities', startMonth: '2026-01' };
  const s = periodSummary({ ...base, kind: 'week', anchor: '2026-12-01', fixed: [mortgage] }); // Nov 29 - Dec 5
  assert.equal(s.fixedItems.length, 1);
  assert.deepEqual(s.fixedItems[0].parts, [
    { month: '2026-11', days: 2, dim: 30, cents: 17333 },
    { month: '2026-12', days: 5, dim: 31, cents: 41935 },
  ]);
  assert.equal(s.fixedTotal, 17333 + 41935);
});

test('the weekly pieces of a month add up to exactly the monthly bill', () => {
  for (const amountCents of [260000, 1549, 14200, 99999]) {
    const f = { id: 'm', name: 'Bill', amountCents, categoryId: 'cat-utilities', startMonth: '2026-01' };
    const got = {};
    for (let d = 0; d < 53; d += 1) {
      const anchor = new Date(Date.UTC(2026, 8, 27 + d * 7)).toISOString().slice(0, 10);
      const s = periodSummary({ ...base, kind: 'week', anchor, fixed: [f] });
      for (const p of s.fixedItems[0]?.parts ?? []) got[p.month] = (got[p.month] ?? 0) + p.cents;
    }
    for (const m of ['2026-10', '2026-11', '2026-12', '2027-01', '2027-02']) assert.equal(got[m], amountCents, m);
  }
});

test('monthly set-aside: split by days, and its weeks add up to the month', () => {
  const at = (anchor, kind = 'week') => periodSummary({ ...base, savingsGoalCents: 50000, kind, anchor }).savingsGoal;
  assert.equal(at('2026-12-01'), 3333 + 8065); // Nov 29-30 (2/30) + Dec 1-5 (5/31)
  assert.equal(at('2026-12-09', 'month'), 50000);
  const jan1to2 = 3226; // 50000 * 2 / 31, the January end of the last week
  assert.equal(8065 + at('2026-12-06') + at('2026-12-13') + at('2026-12-20') + at('2026-12-27') - jan1to2, 50000);
});

test('monthly income gives the same amount every week, across months too', () => {
  const at = (anchor) => periodSummary({ ...base, incomeCents: 520000, kind: 'week', anchor }).baseIncome;
  assert.deepEqual(['2026-11-10', '2026-12-01', '2026-12-09', '2027-02-10'].map(at), [120000, 120000, 120000, 120000]);
});

test('left to spend = regular income - set-aside - fixed - variable; extra income only raises savings', () => {
  const s = periodSummary({ ...saveData, kind: 'week', anchor: '2026-12-01', startDate: '2026-12-01' });
  assert.equal(s.days, 5);
  assert.ok(s.extraIncomeTotal > 0);
  assert.equal(s.remaining, s.baseIncome - s.savingsGoal - s.fixedTotal - s.variableTotal);
  assert.equal(s.saved, s.remaining + s.savingsGoal + s.extraIncomeTotal);
  const without = periodSummary({ ...saveData, incomes: [], kind: 'week', anchor: '2026-12-01', startDate: '2026-12-01' });
  assert.equal(s.remaining, without.remaining);
  assert.equal(s.saved, without.saved + s.extraIncomeTotal);
});

test('a week across two months honours each month\'s start, stop and skips', () => {
  // Nov 29 - Dec 5: 2 days in November, 5 in December.
  const week = (f) => periodSummary({ ...base, kind: 'week', anchor: '2026-12-01', fixed: [f] }).fixedTotal;
  const f = { id: 'x', name: 'Gym', amountCents: 9300, categoryId: 'cat-other', startMonth: '2026-01' };
  const nov = 620; // 9300 * 2 / 30
  const dec = 1500; // 9300 * 5 / 31
  assert.equal(week(f), nov + dec);
  assert.equal(week({ ...f, skips: ['2026-12'] }), nov);
  assert.equal(week({ ...f, skips: ['2026-11'] }), dec);
  assert.equal(week({ ...f, endMonth: '2026-11' }), nov);
  assert.equal(week({ ...f, startMonth: '2026-12' }), dec);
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

test('extra income adds to the month but not to left-to-spend', () => {
  const s = monthSummary({ ...base, incomes: [inc('2026-11-30', 25050), inc('2026-12-01', 99)], expenses: [exp('2026-11-02', 300000)], month: '2026-11' });
  assert.equal(s.income, 335050);
  assert.equal(s.remaining, 10000);
  assert.equal(s.saved, 35050);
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
  assert.equal(s.remaining, 310000 - 14500); // the refund helps; extra income doesn't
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
  const nov = monthSummary({ ...data, month: '2026-11' }); // Nov 15-30: 16 of 30 days
  assert.equal(nov.partialStart, true);
  assert.equal(nov.income, Math.round(310000 * 16 / 30));
  assert.equal(nov.fixedTotal, Math.round(260000 * 16 / 30));
  assert.equal(nov.beforeStart, false);
  const weekBefore = periodSummary({ ...data, kind: 'week', anchor: '2026-11-10' }); // Nov 8-14
  assert.equal(weekBefore.income, 0);
  assert.equal(weekBefore.fixedTotal, 0);
  const weekOf = periodSummary({ ...data, kind: 'week', anchor: '2026-11-15' }); // Nov 15-21
  assert.equal(weekOf.fixedTotal, Math.round(260000 * 7 / 30));
  const year = periodSummary({ ...data, kind: 'year', anchor: '2026-06-01' });
  assert.equal(year.income, Math.round(310000 * 16 / 30) + 310000); // from Nov 15, then all of Dec
});

const saveData = {
  incomeCents: 590000, savingsGoalCents: 50000, categories: cats,
  fixed: [{ id: 'm', name: 'Mortgage', amountCents: 260000, categoryId: 'cat-utilities', startMonth: '2026-01' }],
  expenses: [exp('2026-11-28', 777700), exp('2026-11-30', 12000), exp('2026-12-03', 20000), exp('2026-12-10', 30000), exp('2026-12-18', 25000)],
  incomes: [inc('2026-12-05', 25000), { id: 'r', amountCents: 500, description: 'Refund', date: '2026-12-08', categoryId: 'cat-groceries' }],
};
const weekView = (anchor, startDate) => periodSummary({ ...saveData, kind: 'week', anchor, startDate });

test('savings bar = every week\'s Left to spend + set-aside + extra income, this week included, to the cent', () => {
  const startDate = '2026-11-29';
  const p = savingsProgress({ startDate, today: '2026-12-23', ...saveData });
  const weeks = ['2026-11-29', '2026-12-06', '2026-12-13', '2026-12-23'].map((w) => weekView(w, startDate));
  assert.equal(p.weeks, 3); // finished ones
  assert.equal(p.saved, weeks.reduce((t, s) => t + s.remaining + s.savingsGoal + s.extraIncomeTotal, 0));
  assert.equal(p.thisWeek, weeks[3].remaining + weeks[3].savingsGoal + weeks[3].extraIncomeTotal);
  // Nothing jumps when the week ends; Sunday just starts the next week.
  const sunday = savingsProgress({ startDate, today: '2026-12-27', ...saveData });
  assert.equal(sunday.saved - sunday.thisWeek, p.saved);
});

test('anything added this week moves the savings bar right away', () => {
  const at = (more = {}) => savingsProgress({ startDate: '2026-11-29', today: '2026-12-23', ...saveData, ...more }).saved;
  const now = at();
  assert.equal(at({ expenses: [...saveData.expenses, exp('2026-12-23', 4000)] }), now - 4000);
  assert.equal(at({ incomes: [...saveData.incomes, inc('2026-12-23', 7500)] }), now + 7500);
  assert.equal(at({ incomes: [...saveData.incomes, { ...inc('2026-12-22', 1200), categoryId: 'cat-groceries' }] }), now + 1200);
  assert.equal(at({ savingsGoalCents: 60000 }), now); // still your money: only moves from left to spend
  const bill = { id: 'n', name: 'New', amountCents: 3100, categoryId: 'cat-utilities', startMonth: '2026-12' };
  assert.equal(at({ fixed: [...saveData.fixed, bill] }), now - 2600); // Dec 1-26
});

test('an overspent week lowers the savings total', () => {
  const at = (expenses) => savingsProgress({ startDate: '2026-11-29', today: '2026-12-23', ...saveData, expenses }).saved;
  assert.equal(at([...saveData.expenses, exp('2026-12-15', 200000)]), at(saveData.expenses) - 200000);
});

test('starting mid-week counts only the days from the start date, across a year end too', () => {
  const s = weekView('2026-12-02', '2026-12-03'); // Thu Dec 3 - Sat Dec 5: 3 of 7 days
  assert.equal(s.partialStart, true);
  assert.equal(s.baseIncome, Math.round(Math.round(590000 * 12 / 52) * 3 / 7));
  assert.equal(s.variableTotal, 20000); // Nov 30 is before the start
  assert.ok(weekView('2027-01-01', '2027-01-01').baseIncome > 0); // week mostly in December
  assert.deepEqual(savingsProgress({ startDate: '2026-12-11', today: '2026-12-10', ...saveData }), { saved: 0, thisWeek: 0, weeks: 0, finished: [], current: null });
});

test('biweekly pay: half a paycheck a week, 26 a year, 26/12 in a month', () => {
  const pay = { ...base, paycheckCents: 200000, incomeCents: paycheckToMonthly(200000) };
  assert.equal(pay.incomeCents, 433333);
  const wk = (anchor, more = {}) => periodSummary({ ...pay, ...more, kind: 'week', anchor }).baseIncome;
  assert.equal(wk('2026-12-02'), 100000);
  assert.equal(wk('2026-12-09'), 100000); // same every week, payday or not
  assert.equal(wk('2026-12-02', { startDate: '2026-12-03' }), Math.round(200000 * 3 / 14)); // starts Thursday
  assert.equal(wk('2026-11-18', { startDate: '2026-12-03' }), 0);
  assert.equal(monthSummary({ ...pay, month: '2026-12' }).baseIncome, 433333);
  assert.equal(periodSummary({ ...pay, kind: 'year', anchor: '2026-05-01' }).baseIncome, 5200000);
});

test('weekly leftover = paycheck share + extra income - fixed - spending, and the weeks add up', () => {
  const p = savingsProgress({ startDate: '2026-11-29', today: '2026-12-23', ...saveData, paycheckCents: 270000, incomeCents: paycheckToMonthly(270000) });
  const first = p.finished[0]; // Nov 29 - Dec 5: 1350 pay + 250 extra - 592.68 mortgage - 320 spent
  assert.deepEqual([first.income, first.spent, first.leftover], [160000, 91268, 68732]);
  assert.equal(p.saved, [...p.finished, p.current].reduce((t, w) => t + w.income - w.spent, 0));
});

test('transactions table: each week\'s rows add up to its leftover, and running savings to the bar', () => {
  const p = savingsProgress({ startDate: '2026-11-29', today: '2026-12-23', ...saveData, paycheckCents: 270000 });
  const sum = (list, f = (x) => x.amountCents) => list.reduce((t, x) => t + f(x), 0);
  let running = 0;
  for (const w of [...p.finished, p.current]) {
    const s = w.summary;
    const rows = s.baseIncome + sum(s.extraIncomes) - sum(s.fixedItems, (f) => f.periodCents) - sum(s.variableItems) + sum(s.refunds);
    assert.equal(rows, w.leftover);
    running += rows;
    assert.equal(w.savedAfter, running);
  }
  assert.equal(p.current.savedAfter, p.saved);
});

test('uncountedEntries: every entry is in exactly one week or listed as uncounted', () => {
  const data = { ...saveData, startDate: '2026-11-29', today: '2026-12-23', expenses: [...saveData.expenses, exp('2026-12-26', 100), exp('2026-12-27', 200)] };
  const { before, later } = uncountedEntries(data);
  assert.deepEqual(before.expenses.map((e) => e.date), ['2026-11-28']);
  assert.deepEqual(later.expenses.map((e) => e.date), ['2026-12-27']);
  const p = savingsProgress(data);
  const counted = [...p.finished, p.current].reduce((t, w) => t + w.summary.variableItems.length, 0);
  assert.equal(counted + 2, data.expenses.length);
});
