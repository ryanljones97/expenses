import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBackup, parseBackup, buildCsv, buildWeeklyCsv, csvCell, entriesBetween } from '../js/backup.js';
import { defaultCategories } from '../js/categories.js';
import { defaultDateFor } from '../js/totals.js';

const sample = () => ({
  incomeCents: 400000,
  savingsGoalCents: 50000,
  categories: defaultCategories(),
  expenses: [
    { id: 'e1', amountCents: 1250, description: 'Coffee, beans', date: '2026-10-31', categoryId: 'cat-dining', note: 'said "great"', createdAt: '2026-10-31T10:00:00.000Z', updatedAt: '2026-10-31T10:00:00.000Z' },
    { id: 'e2', amountCents: 9999, description: '=HYPERLINK("x")', date: '2026-11-01', categoryId: 'cat-shopping', note: '' },
  ],
  fixed: [
    { id: 'f1', name: 'Netflix', amountCents: 1549, categoryId: 'cat-other', startMonth: '2026-09', endMonth: null },
    { id: 'f2', name: 'Gym', amountCents: 4000, categoryId: 'cat-other', startMonth: '2026-08', endMonth: '2026-09' },
  ],
});
const json = (obj) => JSON.stringify(obj);

test('backup round-trips exactly', () => {
  const data = sample();
  const parsed = parseBackup(json(buildBackup(data, new Date('2026-11-12T00:00:00Z'))));
  assert.equal(parsed.incomeCents, data.incomeCents);
  assert.equal(parsed.savingsGoalCents, data.savingsGoalCents);
  assert.deepEqual(parsed.categories, data.categories);
  assert.deepEqual(parsed.fixed, data.fixed);
  assert.deepEqual(parsed.expenses.map((e) => [e.id, e.amountCents, e.date, e.categoryId]), data.expenses.map((e) => [e.id, e.amountCents, e.date, e.categoryId]));
  assert.equal(parsed.exportedAt, '2026-11-12T00:00:00.000Z');
});

test('import rejects files that are not ours or are from the future', () => {
  assert.throws(() => parseBackup('not json'), /valid JSON/);
  assert.throws(() => parseBackup(json({ hello: 1 })), /isn’t an Expenses backup/);
  assert.throws(() => parseBackup(json({ ...buildBackup(sample()), version: 99 })), /newer version/);
});

test('import rejects float money, bad dates and dangling categories', () => {
  const bad = (mutate) => { const b = buildBackup(sample()); mutate(b); return () => parseBackup(json(b)); };
  assert.throws(bad((b) => { b.expenses[0].amountCents = 12.5; }), /whole cents/);
  assert.throws(bad((b) => { b.expenses[0].amountCents = 0; }), /above 0/);
  assert.throws(bad((b) => { b.settings.incomeCents = 4000.01; }), /Income/);
  assert.throws(bad((b) => { b.expenses[0].date = '2026-02-30'; }), /YYYY-MM-DD/);
  assert.throws(bad((b) => { b.expenses[0].categoryId = 'gone'; }), /category that isn’t in the backup/);
  assert.throws(bad((b) => { b.fixed[0].categoryId = 'gone'; }), /category that isn’t in the backup/);
  assert.throws(bad((b) => { b.fixed[1].endMonth = '2026-01'; }), /endMonth/);
  assert.throws(bad((b) => { b.expenses[1].id = 'e1'; }), /duplicate id/);
  assert.throws(bad((b) => { b.categories[1].name = 'groceries'; }), /both called/);
  assert.throws(bad((b) => { b.categories = []; }), /no categories/);
  assert.throws(bad((b) => { b.settings.savingsGoalCents = 500000; }), /more than income/);
});

test('import fills colours for categories that lack them and renumbers order', () => {
  const b = buildBackup(sample());
  b.categories = [{ id: 'x', name: 'X', order: 5 }, { id: 'y', name: 'Y', order: 2 }];
  b.expenses = []; b.fixed = [];
  const parsed = parseBackup(json(b));
  assert.deepEqual(parsed.categories.map((c) => [c.id, c.order]), [['y', 0], ['x', 1]]);
  assert.ok(parsed.categories.every((c) => Number.isInteger(c.colorSlot)));
});

test('csvCell quotes and neutralises formulas', () => {
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('line\nbreak'), '"line\nbreak"');
  assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(csvCell('@cmd'), "'@cmd");
});

test('CSV: amounts from cents, fixed items expanded per month, sorted by date', () => {
  const csv = buildCsv(sample(), '2026-11');
  assert.ok(csv.startsWith('﻿Date,Month,Description,Category,Amount (USD),Type,Note\r\n'));
  const lines = csv.trim().split('\r\n').slice(1);
  assert.deepEqual(lines, [
    "2026-08-01,2026-08,Gym,Other,40.00,Fixed monthly,",
    "2026-09-01,2026-09,Gym,Other,40.00,Fixed monthly,",
    "2026-09-01,2026-09,Netflix,Other,15.49,Fixed monthly,",
    "2026-10-01,2026-10,Netflix,Other,15.49,Fixed monthly,",
    '2026-10-31,2026-10,"Coffee, beans",Dining,12.50,Expense,"said ""great"""',
    "2026-11-01,2026-11,'=HYPERLINK(\"x\"),Shopping,99.99,Expense,",
    "2026-11-01,2026-11,Netflix,Other,15.49,Fixed monthly,",
  ].map((l) => l.replace("'=HYPERLINK(\"x\")", '"\'=HYPERLINK(""x"")"')));
});

test('default date for a new expense follows the month on screen', () => {
  const today = new Date(2026, 10, 12); // Nov 12 2026, local
  assert.equal(defaultDateFor('2026-11', today), '2026-11-12');
  assert.equal(defaultDateFor('2026-02', today), '2026-02-28');
  assert.equal(defaultDateFor('2024-02', today), '2024-02-29'); // leap year
  assert.equal(defaultDateFor('2025-12', today), '2025-12-31');
  assert.equal(defaultDateFor('2027-01', today), '2027-01-01');
});

test('v2 backup round-trips extra income, balances and skipped months', () => {
  const data = {
    ...sample(),
    fixed: [{ id: 'f1', name: 'Netflix', amountCents: 1549, categoryId: 'cat-other', startMonth: '2026-09', endMonth: null, skips: ['2026-10'] }],
    incomes: [{ id: 'i1', amountCents: 25000, description: 'Bonus', date: '2026-11-15', note: '' }],
    balances: [{ id: 'b1', date: '2026-11-30', checkingCents: -1250, savingsCents: 1000000 }],
  };
  const parsed = parseBackup(json(buildBackup(data)));
  assert.deepEqual(parsed.fixed, data.fixed);
  assert.deepEqual(parsed.incomes.map((i) => [i.id, i.amountCents, i.date]), [['i1', 25000, '2026-11-15']]);
  assert.deepEqual(parsed.balances.map((b) => [b.date, b.checkingCents, b.savingsCents]), [['2026-11-30', -1250, 1000000]]);
});

test('v1 backups (before income and balances) still import', () => {
  const v1 = { ...buildBackup(sample()), version: 1 };
  delete v1.incomes; delete v1.balances;
  const parsed = parseBackup(json(v1));
  assert.deepEqual(parsed.incomes, []);
  assert.deepEqual(parsed.balances, []);
  assert.equal(parsed.expenses.length, 2);
});

test('import rejects bad income, balances and skipped months', () => {
  const bad = (mutate) => { const b = buildBackup({ ...sample(), incomes: [{ id: 'i', amountCents: 100, description: 'x', date: '2026-01-01' }], balances: [{ id: 'b', date: '2026-01-01', checkingCents: 1, savingsCents: 1 }] }); mutate(b); return () => parseBackup(json(b)); };
  assert.throws(bad((b) => { b.incomes[0].amountCents = 1.5; }), /whole cents/);
  assert.throws(bad((b) => { b.balances[0].savingsCents = 0.5; }), /whole cents/);
  assert.throws(bad((b) => { b.fixed[0].skips = ['Nov']; }), /skipped months/);
});

test('CSV: extra income rows, and skipped fixed months left out', () => {
  const csv = buildCsv({
    categories: defaultCategories(), expenses: [],
    fixed: [{ id: 'f', name: 'Gym', amountCents: 4000, categoryId: 'cat-other', startMonth: '2026-09', skips: ['2026-10'] }],
    incomes: [{ id: 'i', amountCents: 25000, description: 'Bonus', date: '2026-10-15', note: '' }],
  }, '2026-11');
  const lines = csv.trim().split('\r\n').slice(1);
  assert.deepEqual(lines, [
    '2026-09-01,2026-09,Gym,Other,40.00,Fixed monthly,',
    '2026-10-15,2026-10,Bonus,,250.00,Income,',
    '2026-11-01,2026-11,Gym,Other,40.00,Fixed monthly,',
  ]);
});

test('v3 backup keeps the start date, savings goal and refund categories', () => {
  const data = {
    ...sample(), startDate: '2026-11-03', savingsTargetCents: 500000,
    incomes: [{ id: 'r', amountCents: 2500, description: 'Return', date: '2026-11-20', note: '', categoryId: 'cat-groceries' }],
    balances: [],
  };
  const parsed = parseBackup(json(buildBackup(data)));
  assert.equal(parsed.startDate, '2026-11-03');
  assert.equal(parsed.savingsTargetCents, 500000);
  assert.equal(parsed.incomes[0].categoryId, 'cat-groceries');
  const bad = JSON.parse(json(buildBackup(data))); bad.incomes[0].categoryId = 'gone';
  assert.throws(() => parseBackup(json(bad)), /category that isn’t in the backup/);
  const csv = buildCsv({ ...data, fixed: [] }, '2026-11');
  assert.ok(csv.includes('2026-11-20,2026-11,Return,Groceries,25.00,Refund,'));
});

test('delete by date range: inclusive at both ends; open ends mean no limit; fixed never included', () => {
  const data = {
    expenses: [{ id: 'a', date: '2026-11-28' }, { id: 'b', date: '2026-11-29' }, { id: 'c', date: '2026-12-05' }],
    incomes: [{ id: 'i', date: '2026-11-01' }, { id: 'r', date: '2026-11-29', categoryId: 'g' }],
    balances: [{ id: 'x', date: '2026-11-01' }, { id: 'y', date: '2026-12-01' }],
    fixed: [{ id: 'f', startMonth: '2026-01' }],
  };
  const ids = (sel) => [sel.expenses, sel.incomes, sel.balances].map((l) => l.map((x) => x.id));
  // "Everything before Nov 29": no From, To = Nov 28.
  assert.deepEqual(ids(entriesBetween(data, '', '2026-11-28')), [['a'], ['i'], ['x']]);
  assert.deepEqual(ids(entriesBetween(data, '2026-11-29', '2026-11-29')), [['b'], ['r'], []]);
  assert.deepEqual(ids(entriesBetween(data, '2026-12-01', '')), [['c'], [], ['y']]);
  assert.equal(entriesBetween(data).expenses.length, 3);
  assert.ok(!('fixed' in entriesBetween(data)));
});

test('v4 backup keeps biweekly pay; older files import as monthly', () => {
  assert.equal(parseBackup(json(buildBackup({ ...sample(), paycheckCents: 270000 }))).paycheckCents, 270000);
  assert.equal(parseBackup(json(buildBackup(sample()))).paycheckCents, null);
  const bad = buildBackup(sample()); bad.settings.paycheckCents = 1.5;
  assert.throws(() => parseBackup(json(bad)), /paycheck/);
});

const pay = () => ({
  categories: defaultCategories(), incomeCents: 520000, savingsGoalCents: 31000, startDate: '2026-11-29',
  fixed: [{ id: 'f', name: 'Rent', amountCents: 93000, categoryId: 'cat-other', startMonth: '2026-01' }],
  expenses: [{ id: 'e', amountCents: 10000, description: 'Food', date: '2026-12-08', categoryId: 'cat-groceries' }],
  incomes: [{ id: 'i', amountCents: 5000, description: 'Bonus', date: '2026-12-09' }, { id: 'r', amountCents: 1000, description: 'Return', date: '2026-12-10', categoryId: 'cat-groceries' }],
});

test('entries CSV includes regular pay for every week, and no bills from before tracking started', () => {
  const lines = buildCsv(pay(), '2026-12', '2026-12-09').split('\r\n');
  assert.deepEqual(lines.filter((l) => l.includes('Regular income')), [
    '2026-11-29,2026-11,Regular pay for the week,,1200.00,Regular income,',
    '2026-12-06,2026-12,Regular pay for the week,,1200.00,Regular income,',
  ]);
  assert.equal(lines.filter((l) => l.includes('Rent')).length, 2);
});

test('weekly CSV shows the same calculation as the app', () => {
  const lines = buildWeeklyCsv(pay(), '2026-12-09').trim().split('\r\n').slice(1);
  assert.deepEqual(lines, [
    '2026-11-29,2026-12-05,1200.00,0.00,1200.00,212.00,0.00,212.00,988.00,70.67,917.33,988.00,Finished',
    '2026-12-06,2026-12-12,1200.00,50.00,1250.00,210.00,90.00,300.00,950.00,70.00,880.00,1938.00,This week so far',
  ]);
});
