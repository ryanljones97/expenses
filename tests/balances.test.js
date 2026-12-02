import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateBalance, monthlyBalances, forecastBalances, slope } from '../js/balances.js';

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
  const series = monthlyBalances([entry('2026-10-31', 50000, 0), entry('2026-11-30', 10000, 0)]);
  const f = forecastBalances(series, { months: 2 });
  assert.deepEqual(f.points.map((p) => p.checking), [-30000, -70000]);
});
