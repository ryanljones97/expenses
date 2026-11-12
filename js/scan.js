// Receipt scanning via the Anthropic Messages API, called straight from the
// browser with the user's own API key. This is the ONLY network request the
// app ever makes, and it happens only when the user taps Scan.
//
// Raw fetch (not the SDK) on purpose: the app is a no-build static site whose
// Content-Security-Policy only allows its own scripts.
//
// Only total, date, merchant and category are read: no line items.
import { parseCents } from './money.js';
import { isISODate } from './totals.js';

export const API_URL = 'https://api.anthropic.com/v1/messages';
export const SCAN_MODEL = 'claude-opus-5-5';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

export class ScanError extends Error {
  constructor(message, { retryable = false } = {}) {
    super(message);
    this.retryable = retryable;
  }
}

/** Request body for one receipt image (base64, no data: prefix). */
export function buildScanRequest({ imageBase64, mediaType = 'image/jpeg', categoryNames, today, fallbacks = true }) {
  const body = {
    model: SCAN_MODEL,
    max_tokens: 4000,
    // Simple extraction: low effort keeps it fast and cheap.
    output_config: {
      effort: 'low',
      format: {
        type: 'json_schema',
        schema: {
          type: 'object',
          properties: {
            readable: { type: 'boolean' },
            total: { type: 'string' },
            date: { type: 'string' },
            merchant: { type: 'string' },
            category: { type: 'string', enum: ['', ...categoryNames] },
          },
          required: ['readable', 'total', 'date', 'merchant', 'category'],
          additionalProperties: false,
        },
      },
    },
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: mediaType, data: imageBase64 } },
        {
          type: 'text',
          text: [
            'This photo should be a purchase receipt. Read only these fields (do not list line items):',
            '- readable: false if this is not a receipt or the total amount paid cannot be read.',
            '- total: the final amount paid (grand total after tax, tip and discounts) as plain digits with a dot, e.g. "23.45". No currency symbol. Empty string if unknown.',
            `- date: the purchase date as YYYY-MM-DD, or empty string if not shown. Today is ${today}; receipts are usually from the last few weeks.`,
            '- merchant: the store or business name, short (under 40 characters). Empty string if unknown.',
            `- category: the best match from this list, or empty string if none fits: ${categoryNames.join(', ')}.`,
          ].join('\n'),
        },
      ],
    }],
  };
  // Server-side fallback: if the model declines, the API retries on another model.
  if (fallbacks) body.fallbacks = 'default';
  return body;
}

/**
 * Turn the API's JSON into form values. Never throws for odd data: anything
 * missing or invalid is simply left for the user to fill in.
 * Returns { prefill: { amount, description, date, categoryId }, missing: [fields] }.
 */
export function parseScanResponse(apiJson, categories, today) {
  if (apiJson?.stop_reason === 'refusal') throw new ScanError('The receipt couldn’t be processed. Enter it manually.');
  if (apiJson?.stop_reason === 'max_tokens') throw new ScanError('The scan was cut short. Try again.', { retryable: true });

  const text = (apiJson?.content ?? []).find((b) => b.type === 'text')?.text;
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ScanError('The scan came back in an unexpected format. Try again.', { retryable: true });
  }
  if (!data.readable) throw new ScanError('Couldn’t read a total on that photo. Try a sharper, flatter photo, or enter it manually.');

  const prefill = {};
  const missing = [];

  const cents = parseCents(String(data.total ?? ''));
  if (cents != null && cents > 0) prefill.amount = (cents / 100).toFixed(2); // display only; re-parsed as cents on save
  else missing.push('amount');

  const merchant = String(data.merchant ?? '').trim().slice(0, 80);
  if (merchant) prefill.description = merchant;
  else missing.push('description');

  // Accept the date unless it's invalid or in the future.
  if (isISODate(data.date) && data.date <= today) prefill.date = data.date;
  else missing.push('date');

  const cat = categories.find((c) => c.name.toLowerCase() === String(data.category ?? '').toLowerCase());
  if (cat) prefill.categoryId = cat.id;
  else missing.push('category');

  return { prefill, missing };
}

/** A plain-language message for a failed HTTP response. */
export function describeHttpError(status, body) {
  const apiMsg = body?.error?.message ?? '';
  if (status === 401) return new ScanError('Your API key was rejected. Check it in More → Settings.');
  if (status === 403) return new ScanError('Your API key isn’t allowed to do this. Check its permissions in the Anthropic Console.');
  if (status === 402 || /credit|billing/i.test(apiMsg)) return new ScanError('Your Anthropic account is out of credit. Add credit in the Anthropic Console.');
  if (status === 413 || /too large|image/i.test(apiMsg)) return new ScanError('That photo couldn’t be sent. Try a different photo.');
  if (status === 429) return new ScanError('Too many scans at once. Wait a minute and try again.', { retryable: true });
  if (status === 529 || status >= 500) return new ScanError('Anthropic’s service is busy right now. Try again shortly.', { retryable: true });
  return new ScanError(`The scan failed (${status}${apiMsg ? `: ${apiMsg}` : ''}).`);
}

async function post(fetchImpl, apiKey, body, signal, withFallbackBeta) {
  const headers = {
    'content-type': 'application/json',
    'x-api-key': apiKey,
    'anthropic-version': '2026-10-21',
    // Required for calling the API directly from a web page with your own key.
    'anthropic-dangerous-direct-browser-access': 'true',
  };
  if (withFallbackBeta) headers['anthropic-beta'] = FALLBACK_BETA;
  let res;
  try {
    res = await fetchImpl(API_URL, { method: 'POST', headers, body: JSON.stringify(body), signal });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ScanError('No connection. Scanning needs the internet. Enter it manually or try again later.', { retryable: true });
  }
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON error body */
  }
  return { res, json };
}

/**
 * Send one receipt image and return { prefill, missing }.
 * Throws ScanError (with a user-facing message) or AbortError if cancelled.
 */
export async function scanReceipt({ apiKey, imageBase64, mediaType, categories, today, signal, fetchImpl = fetch }) {
  if (!apiKey) throw new ScanError('Add your Anthropic API key in More → Settings to scan receipts.');
  const args = { imageBase64, mediaType, categoryNames: categories.map((c) => c.name), today };

  let { res, json } = await post(fetchImpl, apiKey, buildScanRequest(args), signal, true);
  // If the fallback option itself is rejected, retry once without it.
  if (res.status === 400 && /fallback/i.test(json?.error?.message ?? '')) {
    ({ res, json } = await post(fetchImpl, apiKey, buildScanRequest({ ...args, fallbacks: false }), signal, false));
  }
  if (!res.ok) throw describeHttpError(res.status, json);
  return parseScanResponse(json, categories, today);
}
