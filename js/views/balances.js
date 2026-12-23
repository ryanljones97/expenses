// Balances: checking & savings you enter by hand, month-to-month history and a forecast.
import { h, svg, toast, refresh, confirmDialog } from '../dom.js';
import { state, saveBalance, deleteBalance } from '../store.js';
import { monthlyBalances, forecastBalances, validateBalance, monthlyPlan, FORECAST_MONTHS, TREND_MIN_MONTHS } from '../balances.js';
import { formatCents, centsToInput } from '../money.js';
import { monthLabel, todayISO } from '../totals.js';
import { topbar, field, deletableRow, shortDate } from './ui.js';

const SHOWN_MONTHS = 12; // history shown on the chart

/** A typical month on paper (see monthlyPlan): used for the forecast until there are 3 months of balances. */
const plan = () => monthlyPlan({
  incomeCents: state.incomeCents, savingsGoalCents: state.savingsGoalCents, fixed: state.fixed,
  expenses: state.expenses, incomes: state.incomes, startDate: state.startDate, today: todayISO(),
});

const shortMonth = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString('en-US', { month: 'short', ...(mo === 1 ? { year: '2-digit' } : {}) });
};
const compact = (cents) => {
  const d = cents / 100;
  const a = Math.abs(d);
  if (a >= 1000) return `${d < 0 ? '−' : ''}$${(a / 1000).toFixed(a >= 10000 ? 0 : 1)}k`;
  return `${d < 0 ? '−' : ''}$${Math.round(a)}`;
};
const signed = (cents) => `${cents > 0 ? '+' : cents < 0 ? '−' : ''}${formatCents(Math.abs(cents))}`;

/** Line chart: checking & savings by month (solid), forecast (dashed). */
function chart(actual, forecast) {
  const W = 340; const H = 200; const L = 46; const R = 14; const T = 12; const B = 26;
  const all = [...actual, ...forecast];
  const first = actual[0].month;
  const idx = (m) => (Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7))) - (Number(first.slice(0, 4)) * 12 + Number(first.slice(5, 7)));
  const maxX = Math.max(1, idx(all.at(-1).month));
  const vals = all.flatMap((p) => [p.checking, p.savings]);
  let lo = Math.min(...vals); let hi = Math.max(...vals);
  if (lo > 0 && lo < hi * 0.4) lo = 0; // start at zero when it doesn't flatten everything
  if (lo === hi) { lo -= 10000; hi += 10000; }
  const pad = (hi - lo) * 0.08;
  if (lo !== 0) lo -= pad; // never pad below a zero baseline
  hi += pad;
  const x = (m) => L + (idx(m) / maxX) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);

  const ticks = [0, 1, 2, 3].map((i) => lo + ((hi - lo) * i) / 3);
  const grid = ticks.map((v) => [
    svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'ch-grid' }),
    svg('text', { x: L - 6, y: y(v) + 4, class: 'ch-label', 'text-anchor': 'end' }, compact(v)),
  ]);

  const path = (pts, key) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.month).toFixed(1)} ${y(p[key]).toFixed(1)}`).join(' ');
  const last = actual.at(-1);
  const series = ['checking', 'savings'].map((key) => [
    svg('path', { d: path(actual, key), class: `ch-line ch-${key}` }),
    forecast.length > 0 && svg('path', { d: path([last, ...forecast], key), class: `ch-line ch-${key} ch-forecast` }),
    actual.map((p) => svg('circle', { cx: x(p.month), cy: y(p[key]), r: 4, class: `ch-dot ch-${key}` },
      svg('title', {}, `${monthLabel(p.month)} · ${key === 'checking' ? 'Checking' : 'Savings'} ${formatCents(p[key])}`))),
  ]);

  const xLabels = [...new Set([first, last.month, forecast.at(-1)?.month].filter(Boolean))].map((m) =>
    svg('text', { x: x(m), y: H - 6, class: 'ch-label', 'text-anchor': m === first && maxX > 0 ? 'start' : 'end' }, shortMonth(m)));
  const nowLine = forecast.length > 0 && svg('line', { x1: x(last.month), x2: x(last.month), y1: T, y2: H - B, class: 'ch-now' });

  return h('figure', { class: 'card chart' },
    h('div', { class: 'ch-legend' },
      h('span', {}, h('i', { class: 'key-dot ch-checking-bg' }), 'Checking'),
      h('span', {}, h('i', { class: 'key-dot ch-savings-bg' }), 'Savings'),
      forecast.length > 0 && h('span', {}, h('i', { class: 'key-dash' }), 'Forecast')),
    svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Balances by month, ${monthLabel(first)} to ${monthLabel(last.month)}${forecast.length ? `, with a ${forecast.length}-month forecast` : ''}. Values are listed below.` },
      grid, nowLine, series, xLabels));
}

function forecastCard(f, series, p) {
  if (f.method === 'none') {
    return h('section', { class: 'card note' },
      h('h2', {}, 'Forecast'),
      h('p', {}, series.length ? 'Add balances in another month to see where you’re heading.' : 'Add your balances to start tracking.'));
  }
  const end = f.points.at(-1);
  const line = (label, cents, cls = '') => h('div', { class: `kv ${cls}` }, h('span', {}, label), h('strong', {}, signed(cents)));
  // The budget math, step by step, so the forecast is easy to check.
  const breakdown = h('div', { class: 'plan' },
    line(state.paycheckCents != null ? 'Pay (average month)' : 'Monthly income', p.income),
    p.extra !== 0 && line('Extra income (typical)', p.extra),
    line('Fixed bills', -p.fixed),
    line('Spending (typical)', -p.variable),
    line('Left each month', p.net, 'plan-net'),
    p.toSavings > 0 && line('→ to savings (set-aside + extra income)', p.toSavings),
    line('→ stays in checking', p.toChecking));
  const basis = f.method === 'trend'
    ? `Based on how your balances actually changed over your last ${Math.min(series.length, 12)} months. Your budget plan says ${signed(p.net)} a month:`
    : `Based on your budget, using ${p.basis}. Once you’ve entered balances in ${TREND_MIN_MONTHS} different months, it switches to how they actually change.`;
  return h('section', { class: 'card forecast' },
    h('h2', {}, `Forecast · ${monthLabel(end.month)}`),
    h('div', { class: 'kv' }, h('span', {}, 'Checking'), h('strong', {}, formatCents(end.checking))),
    h('div', { class: 'kv' }, h('span', {}, 'Savings'), h('strong', {}, formatCents(end.savings))),
    h('div', { class: 'kv total-kv' }, h('span', {}, 'Total'), h('strong', {}, formatCents(end.total))),
    h('p', { class: f.perMonth.total < 0 ? 'trend down' : 'trend up' },
      `${f.perMonth.total < 0 ? '↘' : '↗'} ${signed(f.perMonth.total)} a month`
      + ` (checking ${signed(f.perMonth.checking)}, savings ${signed(f.perMonth.savings)})`),
    h('small', { class: 'hint' }, basis),
    breakdown);
}

export function balancesView() {
  const series = monthlyBalances(state.balances);
  const latest = state.balances[0];
  const p = plan();
  const f = forecastBalances(series, { months: FORECAST_MONTHS, budgetMonthly: { checking: p.toChecking, savings: p.toSavings } });

  const prevMonth = series.length >= 2 ? series.at(-2) : null;
  const current = latest
    ? h('section', { class: 'card summary balances-now' },
        h('p', { class: 'as-of' }, `As of ${shortDate(latest.date)}`),
        h('div', { class: 'kv' }, h('span', {}, 'Checking'), h('strong', {}, formatCents(latest.checkingCents))),
        h('div', { class: 'kv' }, h('span', {}, 'Savings'), h('strong', {}, formatCents(latest.savingsCents))),
        h('div', { class: 'kv total-kv' }, h('span', {}, 'Total'), h('strong', { class: 'big-num' }, formatCents(latest.checkingCents + latest.savingsCents))),
        prevMonth && h('p', { class: series.at(-1).total - prevMonth.total < 0 ? 'trend down' : 'trend up' },
          `${signed(series.at(-1).total - prevMonth.total)} since ${monthLabel(prevMonth.month)}`))
    : h('section', { class: 'card note' },
        h('h2', {}, 'Track your balances'),
        h('p', {}, 'Enter what’s in your checking and savings accounts now and then — once a month is plenty. You’ll see how they change month to month and where they’re heading.'));

  const shown = series.slice(-SHOWN_MONTHS);
  const history = state.balances.map((b, i) => {
    const prev = state.balances[i + 1];
    const total = b.checkingCents + b.savingsCents;
    return deletableRow(
      h('a', { class: 'row', href: `#/balances/${encodeURIComponent(b.id)}` },
        h('span', { class: 'grow' }, shortDate(b.date),
          h('small', {}, `Checking ${formatCents(b.checkingCents)} · Savings ${formatCents(b.savingsCents)}`)),
        h('span', { class: 'amount-stack' },
          h('span', { class: 'amount' }, formatCents(total)),
          prev && h('small', {}, signed(total - prev.checkingCents - prev.savingsCents)))),
      {
        label: `Delete balances from ${shortDate(b.date)}`,
        confirm: { title: 'Delete this entry?', message: `Balances from ${shortDate(b.date)}.\n\nThis can’t be undone.` },
        onDelete: async () => { await deleteBalance(b.id); toast('Entry deleted'); refresh(); },
      });
  });

  return h('div', { class: 'view' },
    topbar('Balances'),
    current,
    shown.length > 0 && chart(shown, f.points),
    forecastCard(f, series, p),
    state.balances.length > 0 && h('h2', { class: 'section-title' }, 'History'),
    state.balances.length > 0 && h('ul', { class: 'list card' }, history),
    h('div', { class: 'fab-group' },
      h('a', { class: 'fab', href: '#/balances/new' }, h('span', { 'aria-hidden': 'true' }, '+'), ' Update balances')));
}

export function balanceFormView(id) {
  const existing = id ? state.balances.find((b) => b.id === id) : null;
  if (id && !existing) {
    return h('div', { class: 'view' }, topbar('Not found', { backTo: '#/balances' }), h('p', { class: 'empty' }, 'That entry no longer exists.'));
  }
  const latest = state.balances[0];
  const view = h('div', { class: 'view' });

  function draw(values, errors = {}) {
    const date = h('input', { name: 'date', type: 'date', value: values.date, max: todayISO(), required: true });
    const checking = h('input', { name: 'checking', type: 'text', inputmode: 'decimal', autocomplete: 'off', class: 'amount-input', autofocus: !existing,
      placeholder: latest ? centsToInput(latest.checkingCents) : '0.00', value: values.checking });
    const savings = h('input', { name: 'savings', type: 'text', inputmode: 'decimal', autocomplete: 'off', class: 'amount-input',
      placeholder: latest ? centsToInput(latest.savingsCents) : '0.00', value: values.savings });
    const form = h('form', { class: 'form', novalidate: true, onSubmit: onSave },
      field('Checking ($)', checking, errors.checking, latest && !existing ? `Last: ${formatCents(latest.checkingCents)} on ${shortDate(latest.date)}` : null),
      field('Savings ($)', savings, errors.savings, latest && !existing ? `Last: ${formatCents(latest.savingsCents)}` : null),
      field('As of', date, errors.date, 'One entry per day; saving the same date again replaces it.'),
      h('div', { class: 'actions sticky' },
        existing && h('button', { type: 'button', class: 'btn danger', onClick: onDelete }, 'Delete'),
        h('button', { type: 'submit', class: 'btn primary grow' }, 'Save balances')));
    view.replaceChildren(topbar(existing ? 'Edit balances' : 'Update balances', { backTo: '#/balances' }), form);
    form.querySelector('[aria-invalid="true"]')?.focus();
  }

  const readForm = () => Object.fromEntries(new FormData(view.querySelector('form')).entries());

  async function onSave(ev) {
    ev.preventDefault();
    const values = readForm();
    const result = validateBalance(values);
    if (result.errors) return draw(values, result.errors);
    await saveBalance(result.balance, existing?.id);
    toast('Balances saved');
    location.hash = '#/balances';
  }

  async function onDelete() {
    const ok = await confirmDialog({ title: 'Delete this entry?', message: `Balances from ${shortDate(existing.date)}.\n\nThis can’t be undone.`, confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    await deleteBalance(existing.id);
    toast('Entry deleted');
    location.hash = '#/balances';
  }

  draw(existing
    ? { date: existing.date, checking: centsToInput(existing.checkingCents), savings: centsToInput(existing.savingsCents) }
    : { date: todayISO(), checking: '', savings: '' });
  return view;
}
