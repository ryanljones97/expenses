// Add / edit extra (one-off) income: bonus, refund, side job...
import { h, back, toast, confirmDialog, refresh } from '../dom.js';
import { state, saveIncome, deleteIncome } from '../store.js';
import { validateIncome } from '../expenses.js';
import { centsToInput, formatCents } from '../money.js';
import { defaultDateIn, periodSummary, periodLabel } from '../totals.js';
import { topbar, field, viewRange, deletableRow, shortDate, categoryPicker } from './ui.js';

/** Income for the week / month / year on the Summary tab: monthly income, each extra income, total. */
export function incomeListView() {
  const s = periodSummary({
    kind: state.period, anchor: state.anchor, incomeCents: state.incomeCents, paycheckCents: state.paycheckCents, savingsGoalCents: state.savingsGoalCents, setAsideWeeklyCents: state.setAsideWeeklyCents,
    categories: state.categories, expenses: [], fixed: [], incomes: state.incomes, startDate: state.startDate,
  });
  const catName = (id) => state.categories.find((c) => c.id === id)?.name ?? 'Uncategorized';
  const biweekly = state.paycheckCents != null;
  const baseNote = (biweekly
    ? { week: 'Half a paycheck', month: 'Average month: 26 paychecks ÷ 12', year: '26 paychecks' }
    : { week: 'By days: this week’s share of each month', month: 'Every month', year: 'Monthly income × 12' })[s.kind];
  const rows = [
    h('li', {}, h('a', { class: 'row', href: '#/settings' },
      h('span', { class: 'grow' }, biweekly ? `Paycheck · ${formatCents(state.paycheckCents)} every 2 weeks` : 'Monthly income', h('small', {}, `${baseNote} · change in Settings`)),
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
    h('li', {}, h('div', { class: 'row total-row' },
      h('span', { class: 'grow' }, 'Total'),
      h('span', { class: 'amount' }, formatCents(s.income)))),
  ];
  const refundRows = s.refunds.map((i) => deletableRow(
    h('a', { class: 'row', href: `#/income/${encodeURIComponent(i.id)}` },
      h('span', { class: 'grow' }, i.description, h('small', {}, `${shortDate(i.date)} · refund to ${catName(i.categoryId)}`)),
      h('span', { class: 'amount income-amount' }, `−${formatCents(i.amountCents)}`)),
    {
      label: `Delete ${i.description}`,
      confirm: { title: 'Delete this refund?', message: `“${i.description}” · ${formatCents(i.amountCents)}\n\nThis can’t be undone.` },
      onDelete: async () => { await deleteIncome(i.id); toast('Refund deleted'); refresh(); },
    }));
  return h('div', { class: 'view' },
    topbar('Income', { backTo: '#/', subtitle: periodLabel(s) }),
    h('ul', { class: 'list card' }, rows),
    !s.extraIncomes.length && h('p', { class: 'empty' }, 'No extra income in this period.'),
    refundRows.length > 0 && h('h2', { class: 'section-title' }, 'Refunds · lower spending'),
    refundRows.length > 0 && h('ul', { class: 'list card' }, refundRows),
    h('div', { class: 'fab-group' },
      h('a', { class: 'fab', href: '#/income/new' }, h('span', { 'aria-hidden': 'true' }, '+'), ' Add income')));
}

export function incomeFormView(id) {
  const existing = id ? state.incomes.find((i) => i.id === id) : null;
  if (id && !existing) {
    return h('div', { class: 'view' }, topbar('Not found', { backTo: '#/' }), h('p', { class: 'empty' }, 'That income no longer exists.'));
  }
  const range = viewRange();
  const view = h('div', { class: 'view' });

  function draw(values, errors = {}) {
    const amount = h('input', { name: 'amount', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0.00', value: values.amount, autofocus: !existing, class: 'amount-input' });
    const description = h('input', { name: 'description', type: 'text', maxlength: '80', autocomplete: 'off', placeholder: 'e.g. Tax refund', value: values.description });
    const date = h('input', { name: 'date', type: 'date', value: values.date, required: true });
    const note = h('textarea', { name: 'note', rows: '2', maxlength: '500', placeholder: 'Optional' }, values.note ?? '');

    const form = h('form', { class: 'form', novalidate: true, onSubmit: onSave },
      field('Amount ($)', amount, errors.amount),
      field('From', description, errors.description),
      categoryPicker({
        value: values.categoryId ?? '', error: errors.categoryId, noneLabel: 'None — extra income',
        hint: 'Got money back for something (a return or refund)? Pick its category and it lowers that category’s spending instead of counting as income.',
      }),
      field('Date', date, errors.date),
      field('Note', note),
      h('p', { class: 'hint' }, 'Extra income adds to the week, month and year it’s dated in. Your regular pay is set in More → Settings.'),
      h('div', { class: 'actions sticky' },
        existing && h('button', { type: 'button', class: 'btn danger', onClick: onDelete }, 'Delete'),
        h('button', { type: 'submit', class: 'btn primary grow' }, existing ? 'Save changes' : 'Save income')));

    view.replaceChildren(topbar(existing ? 'Edit income' : 'Add income', { backTo: '#/' }), form);
    form.querySelector('[aria-invalid="true"]')?.focus();
  }

  const readForm = () => Object.fromEntries(new FormData(view.querySelector('form')).entries());

  async function onSave(ev) {
    ev.preventDefault();
    const values = readForm();
    const result = validateIncome(values, state.categories);
    if (result.errors) return draw(values, result.errors);
    await saveIncome(result.income, existing?.id);
    const cat = state.categories.find((c) => c.id === result.income.categoryId);
    toast(cat
      ? `Refund: ${cat.name} spending −${formatCents(result.income.amountCents)}`
      : `${existing ? 'Updated' : 'Added'} +${formatCents(result.income.amountCents)}`);
    back('#/');
  }

  async function onDelete() {
    const ok = await confirmDialog({
      title: 'Delete this income?',
      message: `“${existing.description}” · ${formatCents(existing.amountCents)}\n\nThis can’t be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    await deleteIncome(existing.id);
    toast('Income deleted');
    back('#/');
  }

  draw(existing
    ? { ...existing, amount: centsToInput(existing.amountCents) }
    : { amount: '', description: '', date: defaultDateIn(range.start, range.end), note: '', categoryId: '' });
  return view;
}
