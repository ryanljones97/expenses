import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCents, formatCents, centsToInput } from '../js/money.js';

test('parseCents: plain inputs', () => {
  assert.equal(parseCents('12'), 1200);
  assert.equal(parseCents('12.5'), 1250);
  assert.equal(parseCents('12.34'), 1234);
  assert.equal(parseCents('.5'), 50);
  assert.equal(parseCents('5.'), 500);
  assert.equal(parseCents('0'), 0);
  assert.equal(parseCents('  7  '), 700);
  assert.equal(parseCents('$1,234.56'), 123456);
  assert.equal(parseCents('-3.10'), -310);
});

test('parseCents: rounds half-up with string math, not floats', () => {
  assert.equal(parseCents('1.005'), 101); // float math gives 100
  assert.equal(parseCents('1.004'), 100);
  assert.equal(parseCents('0.995'), 100);
  assert.equal(parseCents('19.999'), 2000);
  assert.equal(parseCents('0.29'), 29); // 0.29 * 100 = 28.999999999999996
  assert.equal(parseCents('1.15'), 115); // 1.15 * 100 = 114.99999999999999
});

test('parseCents: rejects junk', () => {
  for (const bad of ['', ' ', 'abc', '1.2.3', '12a', '--1', '.', '$', null, undefined, {}]) {
    assert.equal(parseCents(bad), null, `expected null for ${JSON.stringify(bad)}`);
  }
});

test('parseCents: classic 0.1 + 0.2 is exact in cents', () => {
  assert.equal(parseCents('0.1') + parseCents('0.2'), parseCents('0.3'));
});

test('formatCents', () => {
  assert.equal(formatCents(0), '$0.00');
  assert.equal(formatCents(5), '$0.05');
  assert.equal(formatCents(1250), '$12.50');
  assert.equal(formatCents(123456), '$1,234.56');
  assert.equal(formatCents(100000000), '$1,000,000.00');
  assert.equal(formatCents(-250), '-$2.50');
  assert.throws(() => formatCents(1.5));
});

test('centsToInput round-trips through parseCents', () => {
  for (const c of [0, 5, 99, 100, 1250, 123456]) {
    assert.equal(parseCents(centsToInput(c)), c);
  }
  assert.equal(centsToInput(1250), '12.50');
});
