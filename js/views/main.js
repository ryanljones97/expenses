// Week / month / year summary: income, spending, remaining, savings, fixed and variable tables.
import { h, toast, refresh } from '../dom.js';
import { state, deleteIncome } from '../store.js';
import { periodSummary } from '../totals.js';
import { formatCents } from '../money.js';
import { periodNav, periodToggle, addButton, deletableRow, shortDate, periodWord } from './ui.js';
import { fixedTable } from './fixed.js';

const STATUS_TEXT = { ok: 'On track', warn: 'Running low', over: 'Over budget' };

const pct = (part, whole) => `${(part / whole) * 100}%`;

/**
 * Thin segmented bar, scaled to income (or to spending, if that's bigger):
 * one neutral "Fixed" block first, then a coloured segment per category of
 * variable spending. A hatched zone marks the savings set-aside; a tick marks
 * income when spending runs past it.
 */
function spendingBar(s) {
  const scale = Math.max(s.income, s.totalSpent);
  const parts = [];
  if (s.fixedTotal > 0) parts.push({ name: 'Fixed monthly', total: s.fixedTotal, cls: 'fixed' });
  for (const b of s.byCategory) {
    if (b.total > 0) parts.push({ name: b.category.name, total: b.total, cls: `c${b.category.colorSlot ?? -1}` });
  }
  if (s.uncategorized.total > 0) parts.push({ name: 'Uncategorized', total: s.uncategorized.total, cls: 'c-1' });

  const label = s.totalSpent
    ? `Spent ${formatCents(s.totalSpent)} of ${formatCents(s.income)}: ` + parts.map((p) => `${p.name} ${formatCents(p.total)}`).join(', ')
    : 'Nothing spent yet';
  const bar = h('div', { class: 'stack', role: 'img', 'aria-label': label });
  if (scale <= 0) return bar;

  if (s.savingsGoal > 0 && s.spendable >= 0) {
    const zone = h('span', { class: 'stack-savings', title: `Savings goal ${formatCents(s.savingsGoal)}` });
    zone.style.left = pct(s.spendable, scale);
    zone.style.width = pct(s.savingsGoal, scale);
    bar.append(zone);
  }

  const segs = h('div', { class: 'stack-segs' }, parts.map((p) => {
    const seg = h('span', { class: `seg ${p.cls}`, title: `${p.name}: ${formatCents(p.total)}` });
    seg.style.flexGrow = String(p.total);
    return seg;
  }));
  segs.style.width = pct(s.totalSpent, scale);
  bar.append(segs);

  if (s.totalSpent > s.income && s.income > 0) {
    const tick = h('span', { class: 'stack-tick', title: `Income ${formatCents(s.income)}` });
    tick.style.left = pct(s.income, scale);
    bar.append(tick);
  }
  return bar;
}

const SAVINGS = {
  met: { cls: 'ok', icon: '✓' },
  partial: { cls: 'warn', icon: '!' },
  missed: { cls: 'over', icon: '✕' },
};

function fixedSection(s) {
  if (!s.fixedItems.length && !s.fixedSkipped.length) {
    return h('a', { class: 'card row', href: '#/fixed/new' },
      h('span', { class: 'grow' }, 'Add subscriptions & bills', h('small', {}, 'Rent, Netflix, insurance — counted every month')),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'));
  }
  return fixedTable(s.fixedByCategory, s.fixedTotal, s.kind === 'month'
    ? { mode: 'month', month: s.month, skipped: s.fixedSkipped }
    : { mode: 'period' });
}

/** Monthly income (weekly amount for weeks, ×12 for years), each extra income, + Add, total. */
function incomeSection(s) {
  const baseNote = { week: 'Monthly income · weekly amount', month: 'Every month', year: 'Monthly income × 12' }[s.kind];
  const rows = [
    h('li', {}, h('a', { class: 'row', href: '#/settings' },
      h('span', { class: 'grow' }, 'Monthly income', h('small', {}, baseNote)),
      h('span', { class: s.baseIncome ? 'amount' : 'amount muted' }, formatCents(s.baseIncome)),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'))),
    ...s.extraIncomes.map((i) => deletableRow(
      h('a', { class: 'row', href: `#/income/${encodeURIComponent(i.id)}` },
        h('span', { class: 'grow' }, i.description, h('small', {}, shortDate(i.date), i.note ? ` · ${i.note}` : '')),
        h('span', { class: 'amount income-amount' }, `+${formatCents(i.amountCents)}`)),
      {
        label: `Delete ${i.description}`,
        confirm: { title: 'Delete this income?', message: `“${i.description}” · ${formatCents(i.amountCents)}\n\nThis can’t be undone.` },
        onDelete: async () => { await deleteIncome(i.id); toast('Income deleted'); refresh(); },
      })),
    h('li', {}, h('a', { class: 'row add-row-link', href: '#/income/new' },
      h('span', { class: 'grow' }, '+ Add income', h('small', {}, 'Bonus, refund, side job — one-off amounts')))),
  ];
  if (s.extraIncomes.length) {
    rows.push(h('li', {}, h('div', { class: 'row total-row' },
      h('span', { class: 'grow' }, 'Total'),
      h('span', { class: 'amount' }, formatCents(s.income)))));
  }
  return h('ul', { class: 'list card' }, rows);
}

function savingsSection(s) {
  if (s.savings === 'none') {
    return h('a', { class: 'card row savings-empty', href: '#/settings' },
      h('span', { class: 'grow' }, 'Set a monthly savings goal', h('small', {}, 'Set aside a fixed amount before you budget')),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'));
  }
  const goal = formatCents(s.savingsGoal);
  const text = {
    met: [`On track to save ${goal}`, `${formatCents(s.remaining)} left to spend before you touch it`],
    partial: [`Saving ${formatCents(s.saved)} of ${goal}`, `Dipped into savings by ${formatCents(s.savingsGoal - s.saved)}`],
    missed: [`Nothing saved this ${periodWord()}`, s.saved < 0 ? `Spent ${formatCents(-s.saved)} more than income` : 'All income is spent'],
  }[s.savings];
  const { cls, icon } = SAVINGS[s.savings];

  const meter = h('div', { class: 'meter', role: 'img', 'aria-label': `${formatCents(Math.max(0, s.saved))} of ${goal} saved` }, h('span'));
  meter.firstChild.style.width = pct(Math.min(Math.max(s.saved, 0), s.savingsGoal), s.savingsGoal);

  return h('a', { class: `card savings status-${cls}`, href: '#/settings' },
    h('div', { class: 'savings-head' },
      h('span', { class: 'savings-icon', 'aria-hidden': 'true' }, icon),
      h('span', { class: 'grow' }, h('strong', {}, text[0]), h('small', {}, text[1])),
      h('span', { class: 'savings-goal' }, `${goal}/${{ week: 'wk', month: 'mo', year: 'yr' }[s.kind]}`)),
    meter);
}

export function mainView() {
  const s = periodSummary({
    kind: state.period,
    anchor: state.anchor,
    incomeCents: state.incomeCents,
    savingsGoalCents: state.savingsGoalCents,
    categories: state.categories,
    expenses: state.expenses,
    fixed: state.fixed,
    incomes: state.incomes,
  });
  const hasGoal = s.savingsGoal > 0;

  const summary = h('section', { class: `card summary status-${s.status}` },
    h('div', { class: 'kv' }, h('span', {}, 'Income'), h('strong', {}, formatCents(s.income))),
    hasGoal && h('a', { class: 'kv link', href: '#/settings' }, h('span', {}, 'Savings goal'), h('strong', {}, `−${formatCents(s.savingsGoal)}`)),
    h('div', { class: 'kv' }, h('span', {}, 'Spent'), h('strong', {}, formatCents(s.totalSpent))),
    spendingBar(s),
    (hasGoal || s.fixedTotal > 0) && h('p', { class: 'stack-key' },
      s.fixedTotal > 0 && h('span', { class: 'key-item' }, h('span', { class: 'key-fixed', 'aria-hidden': 'true' }), `Fixed ${formatCents(s.fixedTotal)}`),
      s.fixedTotal > 0 && h('span', { class: 'key-item' }, h('span', { class: 'key-variable', 'aria-hidden': 'true' }), `Variable ${formatCents(s.variableTotal)}`),
      hasGoal && h('span', { class: 'key-item' }, h('span', { class: 'key-hatch', 'aria-hidden': 'true' }), 'Savings')),
    h('div', { class: 'remaining' },
      h('div', {},
        h('span', { class: 'label' }, hasGoal ? 'Left to spend' : 'Remaining'),
        h('span', { class: 'badge' }, STATUS_TEXT[s.status])),
      h('strong', { class: 'big' }, formatCents(s.remaining))),
    s.status === 'over' && h('p', { class: 'over-banner', role: 'alert' }, `Over budget by ${formatCents(-s.remaining)}`),
    s.weekly && h('p', { class: 'prorate-note' }, 'Monthly amounts (income, savings goal, fixed) are shown as a weekly amount: × 12 ÷ 52, the same every week.'),
    state.incomeCents === 0 && h('a', { class: 'hint-link', href: '#/settings' }, 'Set your monthly income →'));

  const rows = s.byCategory.map(({ category, total, count }) =>
    h('li', {},
      h('a', { class: 'row', href: `#/category/${encodeURIComponent(category.id)}` },
        h('span', { class: `dot c${category.colorSlot ?? -1}`, 'aria-hidden': 'true' }),
        h('span', { class: 'grow' }, category.name, h('small', {}, count === 1 ? '1 expense' : `${count} expenses`)),
        h('span', { class: total ? 'amount' : 'amount muted' }, formatCents(total)),
        h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'))));

  if (s.uncategorized.count) {
    rows.push(h('li', {}, h('div', { class: 'row' },
      h('span', { class: 'dot c-1', 'aria-hidden': 'true' }),
      h('span', { class: 'grow' }, 'Uncategorized'),
      h('span', { class: 'amount' }, formatCents(s.uncategorized.total)))));
  }

  const fixedTitle = { week: 'Fixed · weekly', month: 'Fixed monthly', year: 'Fixed · this year' }[s.kind];
  return h('div', { class: 'view' },
    periodToggle(),
    periodNav(),
    summary,
    h('h2', { class: 'section-title' }, 'Income'),
    incomeSection(s),
    h('h2', { class: 'section-title' }, 'Savings goal'),
    savingsSection(s),
    h('h2', { class: 'section-title' }, fixedTitle),
    fixedSection(s),
    h('h2', { class: 'section-title' }, 'Variable spending by category'),
    h('ul', { class: 'list card' }, rows),
    addButton());
}
