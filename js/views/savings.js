// Savings goal bar (top of Summary) and the form to set the goal.
// The bar fills with what you've kept since tracking started: income minus
// spending, counted day by day. Overspending pulls it back down.
import { h, back, toast } from '../dom.js';
import { state, setSavingsTarget } from '../store.js';
import { savingsProgress } from '../totals.js';
import { parseCents, centsToInput, formatCents } from '../money.js';
import { topbar, field, shortDate } from './ui.js';

const signed = (cents) => `${cents >= 0 ? '+' : '−'}${formatCents(Math.abs(cents))}`;

export function savingsBar() {
  const { saved, thisWeek } = savingsProgress({
    startDate: state.startDate, incomeCents: state.incomeCents,
    fixed: state.fixed, expenses: state.expenses, incomes: state.incomes,
  });
  const target = state.savingsTargetCents;
  const since = state.startDate ? `since ${shortDate(state.startDate).replace(/^\w+, /, '')}` : '';

  if (!target) {
    return h('a', { class: 'card savings-bar empty-goal', href: '#/savings-goal' },
      h('div', { class: 'sb-head' },
        h('span', { class: 'sb-title' }, 'Savings'),
        h('strong', { class: saved < 0 ? 'neg' : null }, formatCents(saved))),
      h('p', { class: 'sb-sub' }, `Kept ${since} · `, h('span', { class: 'link-text' }, 'Set a savings goal ›')));
  }

  const pct = Math.max(0, Math.min(100, (saved / target) * 100));
  const meter = h('div', { class: 'sb-meter', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(pct)), 'aria-label': `${Math.round(pct)}% of savings goal` }, h('span'));
  meter.firstChild.style.width = `${pct}%`;
  return h('a', { class: `card savings-bar${saved < 0 ? ' behind' : ''}`, href: '#/savings-goal' },
    h('div', { class: 'sb-head' },
      h('span', { class: 'sb-title' }, 'Savings goal'),
      h('span', {}, h('strong', { class: saved < 0 ? 'neg' : null }, formatCents(saved)), h('span', { class: 'sb-of' }, ` of ${formatCents(target)}`))),
    meter,
    h('p', { class: 'sb-sub' },
      h('span', { class: thisWeek < 0 ? 'neg' : 'pos' }, `${signed(thisWeek)} this week`),
      ` · ${saved >= target ? 'Goal reached!' : `${Math.round(pct)}% · ${formatCents(Math.max(0, target - saved))} to go`}`));
}

export function savingsGoalFormView() {
  const view = h('div', { class: 'view' });
  const { saved } = savingsProgress({
    startDate: state.startDate, incomeCents: state.incomeCents,
    fixed: state.fixed, expenses: state.expenses, incomes: state.incomes,
  });

  function draw(value, error) {
    const input = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'e.g. 5000', value, class: 'amount-input', autofocus: true });
    const form = h('form', { class: 'form', novalidate: true, onSubmit: async (e) => {
      e.preventDefault();
      const cents = parseCents(input.value === '' ? '0' : input.value);
      if (cents == null || cents < 0) return draw(input.value, 'Enter an amount like 5000 or 5000.00');
      await setSavingsTarget(cents);
      toast(cents ? `Savings goal set to ${formatCents(cents)}` : 'Savings goal removed');
      back('#/');
    } },
      field('Savings goal ($)', input, error, 'The total you’re working toward. Leave blank or 0 to just track what you’ve kept.'),
      h('div', { class: 'card note' },
        h('h2', {}, `So far: ${formatCents(saved)}`),
        h('p', {}, `What you’ve kept since you started tracking${state.startDate ? ` (${shortDate(state.startDate)})` : ''}: your monthly income minus fixed bills, counted day by day, plus extra income and refunds, minus everything you’ve spent. It rises week to week, and goes down if you spend more than comes in.`),
        h('p', {}, 'Change the start date in More → Settings.')),
      h('div', { class: 'actions sticky' },
        h('button', { type: 'submit', class: 'btn primary grow' }, 'Save goal')));
    view.replaceChildren(topbar('Savings goal', { backTo: '#/' }), form);
  }
  draw(state.savingsTargetCents ? centsToInput(state.savingsTargetCents) : '');
  return view;
}
