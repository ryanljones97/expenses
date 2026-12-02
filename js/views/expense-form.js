// Add / edit expense.
import { h, back, toast, confirmDialog, alertDialog } from '../dom.js';
import { state, saveExpense, deleteExpense, saveFixed } from '../store.js';
import { validateExpense, validateFixed } from '../expenses.js';
import { centsToInput, formatCents } from '../money.js';
import { defaultDateIn, monthOf, monthLabel } from '../totals.js';
import { topbar, field, categoryPicker, viewRange } from './ui.js';

/**
 * id: existing expense id, or null for new.
 * params (new only): ?cat=<categoryId> pre-selects a category.
 */
export function expenseFormView(id, params = new URLSearchParams()) {
  const existing = id ? state.expenses.find((e) => e.id === id) : null;
  if (id && !existing) {
    return h('div', { class: 'view' }, topbar('Not found', { backTo: '#/' }), h('p', { class: 'empty' }, 'That expense no longer exists.'));
  }

  const initial = existing
    ? { ...existing, amount: centsToInput(existing.amountCents) }
    : {
        amount: '',
        description: '',
        date: defaultDateIn(viewRange().start, viewRange().end),
        categoryId: params.get('cat') || state.categories[0]?.id,
        note: '',
      };

  const range = viewRange();
  const defaultDate = defaultDateIn(range.start, range.end);
  const view = h('div', { class: 'view' });

  function draw(values, errors = {}) {
    const amount = h('input', {
      name: 'amount', type: 'text', inputmode: 'decimal', autocomplete: 'off',
      placeholder: '0.00', value: values.amount, autofocus: !existing, class: 'amount-input',
    });
    const description = h('input', {
      name: 'description', type: 'text', autocomplete: 'off', maxlength: '80',
      placeholder: 'e.g. Costco', value: values.description, enterkeyhint: 'next',
    });
    const date = h('input', { name: 'date', type: 'date', value: values.date, required: true });
    const note = h('textarea', { name: 'note', rows: '2', maxlength: '500', placeholder: 'Optional' }, values.note ?? '');

    // New expenses only: flip to "fixed monthly" (subscriptions, rent...).
    const repeats = !existing && values.repeats === 'on';
    const startMonth = monthOf(values.date || defaultDate);
    const repeatSwitch = !existing && h('label', { class: 'switch-row' },
      h('span', { class: 'grow' }, 'Repeats every month',
        h('small', {}, repeats ? `Counts automatically from ${monthLabel(startMonth)} on` : 'For subscriptions, rent, bills')),
      h('input', { type: 'checkbox', name: 'repeats', role: 'switch', checked: repeats, onChange: () => draw(readForm()) }));

    const dateField = field('Date', date, errors.date);
    const noteField = field('Note', note);
    dateField.hidden = repeats;
    noteField.hidden = repeats;

    const form = h('form', { class: 'form', novalidate: true, onSubmit: onSave },
      field('Amount ($)', amount, errors.amount),
      field(repeats ? 'Name' : 'Description', description, errors.description),
      repeatSwitch,
      dateField,
      categoryPicker({ value: values.categoryId, error: errors.categoryId }),
      noteField,
      h('div', { class: 'actions sticky' },
        existing && h('button', { type: 'button', class: 'btn danger', onClick: onDelete }, 'Delete'),
        h('button', { type: 'submit', class: 'btn primary grow' },
          existing ? 'Save changes' : repeats ? 'Save monthly expense' : 'Save expense')));

    view.replaceChildren(topbar(existing ? 'Edit expense' : 'Add expense', { backTo: '#/' }), form);
    form.querySelector('[aria-invalid="true"]')?.focus();
  }

  const readForm = () => Object.fromEntries(new FormData(view.querySelector('form')).entries());

  async function onSave(ev) {
    ev.preventDefault();
    const values = readForm();
    if (!existing && values.repeats === 'on') return saveAsFixed(values);
    const result = validateExpense(values, state.categories);
    if (result.errors) return draw(values, result.errors);
    try {
      await saveExpense(result.expense, existing?.id);
      // If it landed outside the period on screen, say where it went.
      const d = result.expense.date;
      const outside = d < range.start || d > range.end;
      toast(`${existing ? 'Updated' : 'Saved'} ${formatCents(result.expense.amountCents)}`
        + (outside ? ` to ${monthLabel(monthOf(d))}` : ''));
      back('#/');
    } catch (err) {
      await alertDialog({ title: 'Couldn’t save', message: err.message });
    }
  }

  async function saveAsFixed(values) {
    const result = validateFixed({ name: values.description, amount: values.amount, categoryId: values.categoryId }, state.categories);
    if (result.errors) {
      const { name, ...rest } = result.errors;
      return draw(values, { ...rest, description: name });
    }
    const startMonth = monthOf(values.date || defaultDate);
    await saveFixed(result.fixed, undefined, startMonth);
    toast(`${result.fixed.name}: ${formatCents(result.fixed.amountCents)} every month`);
    back('#/');
  }

  async function onDelete() {
    const ok = await confirmDialog({
      title: 'Delete this expense?',
      message: `“${existing.description}” · ${formatCents(existing.amountCents)}\n\nThis can’t be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    await deleteExpense(existing.id);
    toast('Expense deleted');
    back('#/');
  }

  draw(initial);
  return view;
}
