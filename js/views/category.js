// Expenses in one category for the selected month.
import { h } from '../dom.js';
import { state } from '../store.js';
import { expensesInMonth, monthLabel, sumCents } from '../totals.js';
import { formatCents } from '../money.js';
import { topbar, addButton, shortDate } from './ui.js';

export function categoryView(id) {
  const category = state.categories.find((c) => c.id === id);
  if (!category) {
    return h('div', { class: 'view' }, topbar('Not found', { backTo: '#/' }), h('p', { class: 'empty' }, 'That category no longer exists.'));
  }

  const items = expensesInMonth(state.expenses, state.month)
    .filter((e) => e.categoryId === id)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));

  // Variable expenses only; fixed monthly items live in their own table.
  const list = items.length
    ? h('ul', { class: 'list card' }, items.map((e) =>
        h('li', {},
          h('a', { class: 'row', href: `#/expense/${encodeURIComponent(e.id)}` },
            h('span', { class: 'grow' }, e.description,
              h('small', {}, shortDate(e.date), e.receipt ? ' · Receipt' : '', e.note ? ` · ${e.note}` : '')),
            h('span', { class: 'amount' }, formatCents(e.amountCents)),
            h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')))))
    : h('p', { class: 'empty' }, `No ${category.name} expenses in ${monthLabel(state.month)}.`);

  return h('div', { class: 'view' },
    topbar(category.name, { backTo: '#/', subtitle: `${monthLabel(state.month)} · ${formatCents(sumCents(items))}` }),
    list,
    addButton(`#/expense/new?cat=${encodeURIComponent(id)}`, { categoryId: id }));
}
