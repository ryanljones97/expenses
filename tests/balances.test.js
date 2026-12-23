import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateBalance, monthlyBalances, forecastBalances, slope, monthlyPlan } from '../js/balances.js';

const entry = (date, checkingCents, savingsCents) => ({ id: date, date, checkingCents, savingsCents });

test('validateBalance: cents, negatives allowed, no future dates', () => {
  assert.deepEqual(validateBalance({ date: '2026-12-01', checking: '-25.50', savings: '10,000' }, '2026-12-01').balance,
    { date: '2026-12-01', checkingCents: -2550, savingsCents: 1000000 });
  assert.deepEqual(Object.keys(validateBalance({ date: '2026-12-02', checking: 'x', savings: '' }, '2026-12-01').errors).sort(),
    ['checking', 'date', 'savings']);
});

test('monthly history keeps the latest entry in each month, oldest first', () => {
  const series = monthlyBalances([
    entry('2026-11-30', 300000, 1000000),
    entry('2026-10-05', 200000, 900000),
    entry('2026-11-02', 999, 999),
    entry('2026-10-31', 250000, 950000),
  ]);
  assert.deepEqual(series.map((p) => [p.month, p.checking, p.total]), [
    ['2026-10', 250000, 1200000],
    ['2026-11', 300000, 1300000],
  ]);
});

test('slope is exact on a straight line, and ignores gaps in months', () => {
  assert.equal(slope([{ x: 0, y: 100 }, { x: 1, y: 300 }, { x: 2, y: 500 }]), 200);
  assert.equal(slope([{ x: 0, y: 100 }, { x: 3, y: 700 }]), 200);
});

test('trend forecast continues from the latest balance', () => {
  const series = monthlyBalances([
    entry('2026-09-30', 100000, 500000),
    entry('2026-10-31', 120000, 550000),
    entry('2026-11-30', 140000, 600000),
  ]);
  const f = forecastBalances(series, { months: 3 });
  assert.equal(f.method, 'trend');
  assert.deepEqual(f.perMonth, { checking: 20000, savings: 50000, total: 70000 });
  assert.deepEqual(f.points.map((p) => [p.month, p.checking, p.savings, p.total]), [
    ['2026-12', 160000, 650000, 810000],
    ['2027-01', 180000, 700000, 880000],
    ['2027-02', 200000, 750000, 950000],
  ]);
});

test('with one month of history, the budget estimate is used; with none, no forecast', () => {
  const one = monthlyBalances([entry('2026-11-30', 100000, 500000)]);
  const f = forecastBalances(one, { months: 2, budgetMonthly: { checking: 30000, savings: 50000 } });
  assert.equal(f.method, 'budget');
  assert.deepEqual(f.points.map((p) => p.total), [680000, 760000]);
  assert.equal(forecastBalances(one).method, 'none');
  assert.equal(forecastBalances([]).method, 'none');
});

test('falling balances forecast downward (and can go negative)', () => {
  const series = monthlyBalances([entry('2026-09-30', 90000, 0), entry('2026-10-31', 50000, 0), entry('2026-11-30', 10000, 0)]);
  const f = forecastBalances(series, { months: 2 });
  assert.deepEqual(f.points.map((p) => p.checking), [-30000, -70000]);
});

test('two months of balances is not enough for a trend: the budget plan is used', () => {
  const series = monthlyBalances([entry('2026-10-01', 100000, 0), entry('2026-11-01', 500000, 0)]);
  const f = forecastBalances(series, { months: 1, budgetMonthly: { checking: 1000, savings: 2000 } });
  assert.equal(f.method, 'budget');
  assert.deepEqual(f.perMonth, { checking: 1000, savings: 2000, total: 3000 });
});

test('monthly plan uses full months since tracking started, not this month so far', () => {
  const plan = monthlyPlan({
    incomeCents: 590000, savingsGoalCents: 50000, startDate: '2026-10-05', today: '2026-12-02',
    fixed: [{ id: 'm', name: 'Mortgage', amountCents: 260000, categoryId: 'x', startMonth: '2026-01' }],
    expenses: [
      { id: 'a', date: '2026-10-10', amountCents: 80000 },
      { id: 'b', date: '2026-11-10', amountCents: 120000 },
      { id: 'c', date: '2026-12-01', amountCents: 500 }, // this month: ignored
    ],
    incomes: [
      { id: 'i', date: '2026-11-15', amountCents: 20000 }, // extra
      { id: 'r', date: '2026-11-16', amountCents: 10000, categoryId: 'g' }, // refund lowers November spending
    ],
  });
  assert.equal(plan.months, 2);
  assert.equal(plan.variable, (80000 + 110000) / 2); // 950.00 average
  assert.equal(plan.extra, 10000); // 200.00 over 2 months
  assert.equal(plan.fixed, 260000);
  assert.equal(plan.net, 590000 + 10000 - 260000 - 95000); // 2,450.00
  assert.equal(plan.toSavings, 60000); // set-aside + all extra income
  assert.equal(plan.toChecking, plan.net - 60000);
});

test('monthly plan with no full month yet: projects this month once a week has passed', () => {
  const base = { incomeCents: 310000, startDate: '2026-12-01', expenses: [{ id: 'a', date: '2026-12-02', amountCents: 10000 }] };
  assert.equal(monthlyPlan({ ...base, today: '2026-12-03' }).variable, 10000); // too early: as-is
  assert.equal(monthlyPlan({ ...base, today: '2026-12-10' }).variable, 31000); // 100.00 over 10 days -> 31 days
  assert.equal(monthlyPlan({ ...base, savingsGoalCents: 999999, today: '2026-12-10' }).toSavings, 310000 - 31000); // never more than what's left
});

test('forecast: a start month with only a few tracked days is not used as typical spending', () => {
  const plan = monthlyPlan({ incomeCents: 310000, startDate: '2026-11-29', today: '2026-12-10',
    expenses: [{ id: 'a', date: '2026-11-30', amountCents: 100 }, { id: 'b', date: '2026-12-02', amountCents: 10000 }] });
  assert.equal(plan.months, 0);
  assert.equal(plan.variable, 31000); // December so far, projected - not 1.00 from two days of November
});
