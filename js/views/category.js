// Variable expenses in one category for the week / month / year on screen.
import { h, toast, refresh } from '../dom.js';
import { state, deleteExpense } from '../store.js';
import { periodLabel, sumCents } from '../totals.js';
import { formatCents } from '../money.js';
import { topbar, addButton, shortDate, viewRange, deletableRow } from './ui.js';

export function categoryView(id) {
  const category = state.categories.find((c) => c.id === id);
  if (!category) {
    return h('div', { class: 'view' }, topbar('Not found', { backTo: '#/' }), h('p', { class: 'empty' }, 'That category no longer exists.'));
  }
  const range = viewRange();
  const label = periodLabel(range);

  const items = state.expenses
    .filter((e) => e.categoryId === id && e.date >= range.start && e.date <= range.end)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));

  // Variable expenses only; fixed monthly items live in their own table.
  const list = items.length
    ? h('ul', { class: 'list card' }, items.map((e) => deletableRow(
        h('a', { class: 'row', href: `#/expense/${encodeURIComponent(e.id)}` },
          h('span', { class: 'grow' }, e.description,
            h('small', {}, shortDate(e.date), e.note ? ` · ${e.note}` : '')),
          h('span', { class: 'amount' }, formatCents(e.amountCents))),
        {
          label: `Delete ${e.description}`,
          confirm: { title: 'Delete this expense?', message: `“${e.description}” · ${formatCents(e.amountCents)}\n\nThis can’t be undone.` },
          onDelete: async () => { await deleteExpense(e.id); toast('Expense deleted'); refresh(); },
        })))
    : h('p', { class: 'empty' }, `No ${category.name} expenses in ${label}.`);

  return h('div', { class: 'view' },
    topbar(category.name, { backTo: '#/', subtitle: `${label} · ${formatCents(sumCents(items))}` }),
    list,
    addButton(`#/expense/new?cat=${encodeURIComponent(id)}`));
}
