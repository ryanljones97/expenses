// Money helpers. All amounts are integer cents. User input is parsed as a
// string so we never multiply a float by 100 (0.29 * 100 === 28.999999999999996).

/**
 * Parse user input like "12", "12.5", "$1,234.56", ".99" into integer cents.
 * Rounds half-up on the third decimal digit using string math ("1.005" -> 101).
 * Returns null for anything that isn't a plain decimal number.
 */
export function parseCents(input) {
  if (typeof input === 'number') input = String(input);
  if (typeof input !== 'string') return null;

  let s = input.trim().replace(/[$,\s]/g, '');
  let negative = false;
  if (s.startsWith('-')) {
    negative = true;
    s = s.slice(1);
  }
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;

  const [whole, frac = ''] = s.split('.');
  const digits = (frac + '000').slice(0, 3);
  let cents = Number(whole || '0') * 100 + Number(digits.slice(0, 2));
  if (Number(digits[2]) >= 5) cents += 1;

  if (!Number.isSafeInteger(cents)) return null;
  return negative && cents !== 0 ? -cents : cents;
}

const dollarsFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/** 123456 -> "$1,234.56", -250 -> "-$2.50". Integer math only. */
export function formatCents(cents) {
  assertCents(cents);
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rest = String(abs % 100).padStart(2, '0');
  return `${sign}$${dollarsFmt.format(dollars)}.${rest}`;
}

/** 1250 -> "12.50" (for pre-filling an input). */
export function centsToInput(cents) {
  assertCents(cents);
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export function assertCents(value) {
  if (!Number.isSafeInteger(value)) {
    throw new TypeError(`Expected integer cents, got ${value}`);
  }
}
