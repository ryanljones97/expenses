// Fixed monthly expenses (subscriptions, rent, insurance...): list + form.
// Each one counts automatically in every month from when it was added.
import { h, back, toast, choiceDialog, refresh } from '../dom.js';
import { state, saveFixed, stopFixed, skipFixed, unskipFixed, deleteFixed } from '../store.js';
import { validateFixed } from '../expenses.js';
import { monthSummary, currentMonth, monthLabel } from '../totals.js';
import { centsToInput, formatCents } from '../money.js';
import { topbar, field, categoryPicker, moreTabs, deletableRow, partsText } from './ui.js';

const amountOf = (f) => f.periodCents ?? f.amountCents;

/** Ask how to remove a recurring item: stop from now on, or delete from every month. */
async function removeRecurring(f) {
  const thisMonth = currentMonth();
  const startedThisMonth = f.startMonth >= thisMonth;
  const choice = await choiceDialog({
    title: `Remove “${f.name}”?`,
    message: startedThisMonth
      ? 'It was only added this month, so it will be deleted completely.'
      : `Stop: it no longer counts from ${monthLabel(thisMonth)} on; earlier months keep it.\n\nDelete everywhere: it’s removed from every month, past ones too.`,
    choices: startedThisMonth
      ? [{ label: 'Delete', value: 'delete', kind: 'danger' }]
      : [{ label: 'Stop', value: 'stop', kind: 'primary' }, { label: 'Delete everywhere', value: 'delete', kind: 'danger' }],
  });
  if (choice === 'stop') {
    await stopFixed(f.id);
    toast(`Stopped ${f.name}`);
  } else if (choice === 'delete') {
    await deleteFixed(f.id);
    toast(`Deleted ${f.name}`);
  }
  return !!choice;
}

/** In a month: skip just this month, or edit the recurring item. */
async function occurrenceActions(f, month, refreshView) {
  const choice = await choiceDialog({
    title: `${f.name} · ${monthLabel(month)}`,
    message: `${formatCents(f.amountCents)} every month.\n\nRemove it from ${monthLabel(month)} only, or change the recurring expense.`,
    choices: [
      { label: 'Edit recurring', value: 'edit' },
      { label: `Remove for ${monthLabel(month).split(' ')[0]}`, value: 'skip', kind: 'danger' },
    ],
  });
  if (choice === 'edit') location.hash = `#/fixed/${encodeURIComponent(f.id)}`;
  if (choice === 'skip') {
    await skipFixed(f.id, month);
    toast(`${f.name} removed for ${monthLabel(month)}`);
    refreshView();
  }
}

/**
 * The fixed-expenses table: a header row per category (colour dot, name,
 * subtotal) with its items beneath, then the total.
 *
 * mode 'month':  rows open "remove for this month / edit recurring"; ✕ removes for this month.
 *                Skipped items are listed, crossed out, with Restore.
 * mode 'period': (week/year) rows open the recurring item; no ✕ (skips are per month).
 * mode 'manage': (More → Fixed) rows open the recurring item; ✕ stops or deletes it.
 */
export function fixedTable(groups, total, { mode = 'manage', month, skipped = [], refreshView = refresh } = {}) {
  const rows = [];
  for (const g of groups) {
    // A category with a single item shows as ONE row (dot, item, category name),
    // not a heading plus an item repeating the same amount.
    const single = g.items.length === 1;
    const dot = () => h('span', { class: `dot c${g.category?.colorSlot ?? -1}`, 'aria-hidden': 'true' });
    if (!single) {
      rows.push(h('li', { class: 'group-head' },
        h('div', { class: 'row' },
          dot(),
          h('span', { class: 'grow' }, g.category?.name ?? 'Uncategorized'),
          h('span', { class: 'amount' }, formatCents(g.total)))));
    }
    for (const f of g.items) {
      const split = mode === 'period' && f.parts?.length === 2 && partsText(f.parts); // week across two months
      const inner = single
        ? [dot(),
          h('span', { class: 'grow' }, f.name, h('small', {}, g.category?.name ?? 'Uncategorized'), split && h('small', { class: 'wrap' }, split)),
          h('span', { class: 'amount' }, formatCents(amountOf(f)))]
        : [h('span', { class: 'grow' }, f.name, split && h('small', { class: 'wrap' }, split)),
          h('span', { class: 'amount muted' }, formatCents(amountOf(f)))];
      const itemClass = single ? 'single' : 'group-item';
      if (mode === 'month') {
        const link = h('button', { type: 'button', class: 'row row-btn', onClick: () => occurrenceActions(f, month, refreshView) }, inner);
        const li = deletableRow(link, {
          label: `Remove ${f.name} for ${monthLabel(month)}`,
          confirm: {
            title: `Remove ${f.name} for ${monthLabel(month)}?`,
            message: 'Only this month. It keeps counting in other months, and you can restore it here.',
            confirmLabel: 'Remove',
          },
          onDelete: async () => {
            await skipFixed(f.id, month);
            toast(`${f.name} removed for ${monthLabel(month)}`);
            refreshView();
          },
        });
        li.classList.add(itemClass);
        rows.push(li);
      } else if (mode === 'manage') {
        const link = h('a', { class: 'row', href: `#/fixed/${encodeURIComponent(f.id)}` }, inner);
        rows.push(h('li', { class: `row-line ${itemClass}` }, link,
          h('button', {
            type: 'button', class: 'icon-btn row-del', 'aria-label': `Remove ${f.name}`,
            onClick: async () => { if (await removeRecurring(f)) refreshView(); },
          }, '✕')));
      } else {
        rows.push(h('li', { class: itemClass },
          h('a', { class: 'row', href: `#/fixed/${encodeURIComponent(f.id)}` }, inner,
            h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'))));
      }
    }
  }
  for (const f of skipped) {
    rows.push(h('li', { class: 'row-line skipped' },
      h('div', { class: 'row' },
        h('span', { class: 'grow' }, h('s', {}, f.name), h('small', {}, `Removed for ${monthLabel(month)}`)),
        h('span', { class: 'amount muted' }, h('s', {}, formatCents(f.amountCents)))),
      h('button', {
        type: 'button', class: 'btn restore-btn',
        onClick: async () => {
          await unskipFixed(f.id, month);
          toast(`${f.name} restored for ${monthLabel(month)}`);
          refreshView();
        },
      }, 'Restore')));
  }
  rows.push(h('li', {}, h('div', { class: 'row total-row' },
    h('span', { class: 'grow' }, 'Total'),
    h('span', { class: 'amount' }, formatCents(total)))));
  return h('ul', { class: 'list card fixed-table' }, rows);
}

export function fixedListView() {
  // Items running this month, grouped by category.
  const s = monthSummary({
    incomeCents: 0, categories: state.categories, expenses: [], fixed: state.fixed, month: currentMonth(),
  });
  return h('div', { class: 'view' },
    topbar('More'),
    moreTabs('fixed'),
    h('p', { class: 'section-lead' }, 'Counted automatically every month, separate from your variable spending. ✕ stops or deletes one; to remove a single month, use ✕ on the Summary tab in Month view.'),
    s.fixedItems.length
      ? fixedTable(s.fixedByCategory, s.fixedTotal, { mode: 'manage' })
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
    const skips = existing?.skips ?? [];

    const form = h('form', { class: 'form', novalidate: true, onSubmit: onSave },
      field('Name', name, errors.name),
      field('Amount per month ($)', amount, errors.amount),
      categoryPicker({ value: values.categoryId, error: errors.categoryId }),
      h('p', { class: 'hint' }, existing
        ? `Counting since ${monthLabel(existing.startMonth)}${existing.endMonth ? `, stopped after ${monthLabel(existing.endMonth)}` : ''}. Changing the amount updates every month it counts in.`
          + (skips.length ? ` Removed for: ${skips.map(monthLabel).join(', ')}.` : '')
        : 'Starts counting this month and every month after, until you stop it.'),
      h('div', { class: 'actions sticky' },
        existing && h('button', { type: 'button', class: 'btn danger', onClick: onRemove }, 'Remove…'),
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

  async function onRemove() {
    if (await removeRecurring(existing)) back('#/fixed');
  }

  draw(existing
    ? { name: existing.name, amount: centsToInput(existing.amountCents), categoryId: existing.categoryId }
    : { name: '', amount: '', categoryId: state.categories[0]?.id });
  return view;
}

