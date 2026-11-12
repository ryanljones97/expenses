// Receipt scan logic, with a fake fetch: no network, no API key needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildScanRequest, parseScanResponse, scanReceipt, ScanError, API_URL, SCAN_MODEL } from '../js/scan.js';
import { defaultCategories } from '../js/categories.js';
import { parseCents } from '../js/money.js';

const cats = defaultCategories();
const today = '2026-11-12';
const reply = (obj, extra = {}) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(obj) }], ...extra });
const good = { readable: true, total: '47.83', date: '2026-11-10', merchant: 'Trader Joe’s', category: 'Groceries' };

function fakeFetch(responses) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const r = responses.shift();
    if (r instanceof Error) throw r;
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.json };
  };
  fn.calls = calls;
  return fn;
}

test('request: model, image, schema with the category list, browser + fallback headers', async () => {
  const fetchImpl = fakeFetch([{ status: 200, json: reply(good) }]);
  await scanReceipt({ apiKey: 'sk-ant-test', imageBase64: 'AAAA', categories: cats, today, fetchImpl });
  const { url, init, body } = fetchImpl.calls[0];
  assert.equal(url, API_URL);
  assert.equal(init.headers['x-api-key'], 'sk-ant-test');
  assert.equal(init.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(init.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
  assert.equal(body.model, SCAN_MODEL);
  assert.equal(body.fallbacks, 'default');
  assert.equal(body.messages[0].content[0].source.data, 'AAAA');
  assert.deepEqual(body.output_config.format.schema.properties.category.enum, ['', ...cats.map((c) => c.name)]);
  assert.ok(!('temperature' in body));
});

test('a good scan fills every field; amount re-parses to exact cents', async () => {
  const fetchImpl = fakeFetch([{ status: 200, json: reply(good) }]);
  const { prefill, missing } = await scanReceipt({ apiKey: 'k', imageBase64: 'A', categories: cats, today, fetchImpl });
  assert.deepEqual(prefill, { amount: '47.83', description: 'Trader Joe’s', date: '2026-11-10', categoryId: 'cat-groceries' });
  assert.deepEqual(missing, []);
  assert.equal(parseCents(prefill.amount), 4783);
});

test('partial scans keep what was read and list what is missing', () => {
  const r = parseScanResponse(reply({ readable: true, total: '$1,204.5', date: '2027-01-01', merchant: '', category: '' }), cats, today);
  assert.deepEqual(r.prefill, { amount: '1204.50' });
  assert.deepEqual(r.missing.sort(), ['category', 'date', 'description']); // future date rejected
});

test('unreadable, refused, truncated or malformed replies become friendly errors', () => {
  assert.throws(() => parseScanResponse(reply({ ...good, readable: false }), cats, today), /Couldn’t read a total/);
  assert.throws(() => parseScanResponse({ stop_reason: 'refusal', content: [] }, cats, today), ScanError);
  assert.throws(() => parseScanResponse({ stop_reason: 'max_tokens', content: [] }, cats, today), /cut short/);
  assert.throws(() => parseScanResponse({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'nope' }] }, cats, today), /unexpected format/);
});

test('HTTP failures map to plain-language messages', async () => {
  const run = (status, json = {}) => scanReceipt({ apiKey: 'k', imageBase64: 'A', categories: cats, today, fetchImpl: fakeFetch([{ status, json }]) });
  await assert.rejects(run(401), /API key was rejected/);
  await assert.rejects(run(429), /Too many scans/);
  await assert.rejects(run(529), /busy/);
  await assert.rejects(run(400, { error: { message: 'Your credit balance is too low' } }), /out of credit/);
});

test('no network -> offline message; no key -> settings message', async () => {
  await assert.rejects(
    scanReceipt({ apiKey: 'k', imageBase64: 'A', categories: cats, today, fetchImpl: fakeFetch([new TypeError('Failed to fetch')]) }),
    /No connection/,
  );
  await assert.rejects(scanReceipt({ apiKey: '', imageBase64: 'A', categories: cats, today }), /More → Settings/);
});

test('if the fallback option is rejected, it retries once without it', async () => {
  const fetchImpl = fakeFetch([
    { status: 400, json: { error: { message: 'fallbacks: not supported' } } },
    { status: 200, json: reply(good) },
  ]);
  const { prefill } = await scanReceipt({ apiKey: 'k', imageBase64: 'A', categories: cats, today, fetchImpl });
  assert.equal(prefill.amount, '47.83');
  assert.equal(fetchImpl.calls.length, 2);
  assert.ok(!('fallbacks' in fetchImpl.calls[1].body));
  assert.ok(!('anthropic-beta' in fetchImpl.calls[1].init.headers));
});

test('buildScanRequest without fallbacks has no fallbacks field', () => {
  assert.ok(!('fallbacks' in buildScanRequest({ imageBase64: 'A', categoryNames: ['X'], today, fallbacks: false })));
});
