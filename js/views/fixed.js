// Fixed monthly expenses (subscriptions, rent, insurance...): list + form.
// Each one counts automatically in every month from when it was added.
import { h, back, toast, confirmDialog } from '../dom.js';
import { state, saveFixed, stopFixed } from '../store.js';
import { validateFixed } from '../expenses.js';
import { monthSummary, currentMonth, monthLabel } from '../totals.js';
import { centsToInput, formatCents } from '../money.js';
import { topbar, field, categoryPicker, moreTabs } from './ui.js';

/**
 * The fixed-expenses table: a header row per category (colour dot, name,
 * subtotal) with its items beneath, then the total.
 * groups: monthSummary(...).fixedByCategory
 */
export function fixedTable(groups, total) {
  const rows = [];
  for (const g of groups) {
    rows.push(h('li', { class: 'group-head' },
      h('div', { class: 'row' },
        h('span', { class: `dot c${g.category?.colorSlot ?? -1}`, 'aria-hidden': 'true' }),
        h('span', { class: 'grow' }, g.category?.name ?? 'Uncategorized'),
        h('span', { class: 'amount' }, formatCents(g.total)))));
    for (const f of g.items) {
      rows.push(h('li', { class: 'group-item' },
        h('a', { class: 'row', href: `#/fixed/${encodeURIComponent(f.id)}` },
          h('span', { class: 'grow' }, f.name),
          h('span', { class: 'amount muted' }, formatCents(f.amountCents)),
          h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'))));
    }
  }
  rows.push(h('li', {}, h('div', { class: 'row total-row' },
    h('span', { class: 'grow' }, 'Total'),
    h('span', { class: 'amount' }, formatCents(total)))));
  return h('ul', { class: 'list card' }, rows);
}

export function fixedListView() {
  // Items running this month, grouped by category.
  const s = monthSummary({
    incomeCents: 0, categories: state.categories, expenses: [], fixed: state.fixed, month: currentMonth(),
  });
  return h('div', { class: 'view' },
    topbar('More'),
    moreTabs('fixed'),
    h('p', { class: 'section-lead' }, 'Counted automatically every month, separate from your variable spending.'),
    s.fixedItems.length
      ? fixedTable(s.fixedByCategory, s.fixedTotal)
      : h('p', { class: 'empty' }, 'No fixed expenses yet. Add subscriptions, rent, insurance — anything that’s the same every month.'),
    h('a', { class: 'fab', href: '#/fixed/new' }, h('span', { 'aria-hidden': 'true' }, '+'), ' Add fixed'));
}

export function fixedFormView(id) {
  const existing = id ? state.fixed.find((f) => f.id === id) : null;
  if (id && !existing) {
    return h('div', { class: 'view' }, topbar('Not found', { backTo: '#/fixed' }), h('p', { class: 'empty' }, 'That fixed expense no longer exists.'));
  }
  const view = h('div', { class: 'view' });

  function draw(values, errors = {}) {
    const name = h('input', { name: 'name', type: 'text', maxlength: '60', autocomplete: 'off', placeholder: 'e.g. Netflix', value: values.name, autofocus: !existing });
    const amount = h('input', { name: 'amount', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0.00', value: values.amount, class: 'amount-input' });

    const ended = existing?.endMonth && existing.endMonth < currentMonth();
    const form = h('form', { class: 'form', novalidate: true, onSubmit: onSave },
      field('Name', name, errors.name),
      field('Amount per month ($)', amount, errors.amount),
      categoryPicker({ value: values.categoryId, error: errors.categoryId }),
      h('p', { class: 'hint' }, existing
        ? `Counting since ${monthLabel(existing.startMonth)}${existing.endMonth ? `, stopped after ${monthLabel(existing.endMonth)}` : ''}. Changing the amount updates every month it counts in.`
        : 'Starts counting this month and every month after, until you stop it.'),
      h('div', { class: 'actions sticky' },
        existing && !ended && h('button', { type: 'button', class: 'btn danger', onClick: onStop }, 'Stop'),
        h('button', { type: 'submit', class: 'btn primary grow' }, existing ? 'Save changes' : 'Save')));

    view.replaceChildren(topbar(existing ? 'Edit fixed expense' : 'Add fixed expense', { backTo: '#/fixed' }), form);
    form.querySelector('[aria-invalid="true"]')?.focus();
  }

  const readForm = () => Object.fromEntries(new FormData(view.querySelector('form')).entries());

  async function onSave(ev) {
    ev.preventDefault();
    const values = readForm();
    const result = validateFixed(values, state.categories);
    if (result.errors) return draw(values, result.errors);
    await saveFixed(result.fixed, existing?.id);
    toast(`${existing ? 'Updated' : 'Added'} ${result.fixed.name}`);
    back('#/fixed');
  }

  async function onStop() {
    const onlyThisMonth = existing.startMonth >= currentMonth();
    const ok = await confirmDialog({
      title: onlyThisMonth ? `Remove “${existing.name}”?` : `Stop “${existing.name}”?`,
      message: onlyThisMonth
        ? 'It was only added this month, so it will be deleted completely.'
        : 'It stops counting from this month on. Past months keep it.',
      confirmLabel: onlyThisMonth ? 'Remove' : 'Stop',
      danger: true,
    });
    if (!ok) return;
    await stopFixed(existing.id);
    toast(`Stopped ${existing.name}`);
    back('#/fixed');
  }

  draw(existing
    ? { name: existing.name, amount: centsToInput(existing.amountCents), categoryId: existing.categoryId }
    : { name: '', amount: '', categoryId: state.categories[0]?.id });
  return view;
}
