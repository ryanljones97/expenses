// Savings goal bar (top of Summary) and the form to set the goal.
// The bar adds up what's left over in each week since tracking started, the
// current week included, so every entry moves it right away. An overspent week pulls it back down.
import { h, back, toast } from '../dom.js';
import { state, setSavingsTarget } from '../store.js';
import { savingsProgress } from '../totals.js';
import { parseCents, centsToInput, formatCents } from '../money.js';
import { topbar, field, shortDate } from './ui.js';

const signed = (cents) => `${cents >= 0 ? '+' : '−'}${formatCents(Math.abs(cents))}`;

const progress = () => savingsProgress({
  startDate: state.startDate, incomeCents: state.incomeCents, paycheckCents: state.paycheckCents, savingsGoalCents: state.savingsGoalCents,
  categories: state.categories, fixed: state.fixed, expenses: state.expenses, incomes: state.incomes,
});

export function savingsBar() {
  const { saved, thisWeek } = progress();
  const week = () => h('p', { class: 'sb-sub' },
    h('span', { class: thisWeek < 0 ? 'neg' : 'pos' }, `${signed(thisWeek)} this week`), ' · included');
  const target = state.savingsTargetCents;
  const since = state.startDate ? `since ${shortDate(state.startDate).replace(/^\w+, /, '')}` : '';

  if (!target) {
    return h('a', { class: 'card savings-bar empty-goal', href: '#/savings-goal' },
      h('div', { class: 'sb-head' },
        h('span', { class: 'sb-title' }, 'Savings'),
        h('strong', { class: saved < 0 ? 'neg' : null }, formatCents(saved))),
      h('p', { class: 'sb-sub' }, `Kept ${since} · `, h('span', { class: 'link-text' }, 'Set a savings goal ›')),
      week());
  }

  const pct = Math.max(0, Math.min(100, (saved / target) * 100));
  const meter = h('div', { class: 'sb-meter', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(pct)), 'aria-label': `${Math.round(pct)}% of savings goal` }, h('span'));
  meter.firstChild.style.width = `${pct}%`;
  return h('a', { class: `card savings-bar${saved < 0 ? ' behind' : ''}`, href: '#/savings-goal' },
    h('div', { class: 'sb-head' },
      h('span', { class: 'sb-title' }, 'Savings goal'),
      h('span', {}, h('strong', { class: saved < 0 ? 'neg' : null }, formatCents(saved)), h('span', { class: 'sb-of' }, ` of ${formatCents(target)}`))),
    meter,
    h('p', { class: 'sb-sub' }, saved >= target ? 'Goal reached!' : `${Math.round(pct)}% · ${formatCents(target - saved)} to go`),
    week());
}

export function savingsGoalFormView() {
  const view = h('div', { class: 'view' });
  const { saved, finished, current } = progress();
  const weekRow = (w, now) => h('li', {}, h('div', { class: 'row' },
    h('span', { class: 'grow' }, w.label, h('small', {}, `Income ${formatCents(w.income)} − spent ${formatCents(w.spent)}`)),
    h('span', { class: `amount-stack ${w.leftover < 0 ? 'neg-amount' : ''}` }, h('span', { class: 'amount' }, signed(w.leftover)), now && h('small', {}, 'so far'))));
  const weekList = () => [
    h('h2', { class: 'section-title' }, 'Week by week'),
    h('ul', { class: 'list card' },
      current && weekRow(current, true),
      [...finished].reverse().map((w) => weekRow(w)),
      h('li', {}, h('div', { class: 'row total-row' }, h('span', { class: 'grow' }, 'Total saved'), h('span', { class: 'amount' }, formatCents(saved))))),
  ];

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
        h('p', {}, `What’s left over in each week since you started tracking${state.startDate ? ` (${shortDate(state.startDate)})` : ''}, added up. A week’s leftover is all income (including variable income) minus all spending, so the week’s set-aside is part of it. If you overspend a week, the total goes down.`),
        h('p', {}, 'Weeks run Sunday to Saturday. This week is included, with its full week of pay, bills and set-aside, and changes as soon as you add, edit or delete anything.'),
        h('p', {}, 'Change the start date in More → Settings.')),
      h('div', { class: 'actions' },
        h('button', { type: 'submit', class: 'btn primary grow' }, 'Save goal')));
    view.replaceChildren(topbar('Savings goal', { backTo: '#/' }), form, ...weekList());
  }
  draw(state.savingsTargetCents ? centsToInput(state.savingsTargetCents) : '');
  return view;
}
