// Variable expenses in one category for the week / month / year on screen.
import { h, toast, refresh } from '../dom.js';
import { state, deleteExpense, deleteIncome } from '../store.js';
import { periodLabel, sumCents, countedFrom } from '../totals.js';
import { formatCents } from '../money.js';
import { topbar, addButton, shortDate, viewRange, deletableRow } from './ui.js';

export function categoryView(id) {
  const category = state.categories.find((c) => c.id === id);
  if (!category) {
    return h('div', { class: 'view' }, topbar('Not found', { backTo: '#/' }), h('p', { class: 'empty' }, 'That category no longer exists.'));
  }
  const range = viewRange();
  const label = periodLabel(range);
  const from = countedFrom(range, state.startDate); // same days the Summary counts

  const items = state.expenses
    .filter((e) => e.categoryId === id && e.date >= from && e.date <= range.end)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));

  // Refunds for this category (income with this category) lower its total.
  const refunds = state.incomes
    .filter((i) => i.categoryId === id && i.date >= from && i.date <= range.end)
    .sort((a, b) => b.date.localeCompare(a.date));
  const refundRows = refunds.map((i) => deletableRow(
    h('a', { class: 'row', href: `#/income/${encodeURIComponent(i.id)}` },
      h('span', { class: 'grow' }, i.description, h('small', {}, `${shortDate(i.date)} · refund`)),
      h('span', { class: 'amount income-amount' }, `−${formatCents(i.amountCents)}`)),
    {
      label: `Delete ${i.description}`,
      confirm: { title: 'Delete this refund?', message: `“${i.description}” · ${formatCents(i.amountCents)}\n\nThis can’t be undone.` },
      onDelete: async () => { await deleteIncome(i.id); toast('Refund deleted'); refresh(); },
    }));

  // Variable expenses only; fixed monthly items live in their own table.
  const list = items.length + refunds.length
    ? h('ul', { class: 'list card' }, refundRows, items.map((e) => deletableRow(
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
    topbar(category.name, { backTo: '#/', subtitle: `${label} · ${formatCents(sumCents(items) - sumCents(refunds))}${refunds.length ? ' after refunds' : ''}` }),
    list,
    addButton(`#/expense/new?cat=${encodeURIComponent(id)}`));
}
