// Add / edit expense.
import { h, back, toast, confirmDialog, alertDialog } from '../dom.js';
import { state, saveExpense, deleteExpense, saveFixed } from '../store.js';
import { validateExpense, validateFixed } from '../expenses.js';
import { centsToInput, formatCents } from '../money.js';
import { defaultDateFor, monthOf, monthLabel } from '../totals.js';
import { topbar, field, categoryPicker } from './ui.js';
import { takePendingScan } from './scan.js';

/**
 * id: existing expense id, or null for new.
 * params (new only): ?cat=<categoryId> pre-selects a category.
 * params (new only): ?scan=1 takes the values from a receipt scan, for review.
 * Nothing is saved until the user taps Save.
 */
export function expenseFormView(id, params = new URLSearchParams()) {
  const existing = id ? state.expenses.find((e) => e.id === id) : null;
  if (id && !existing) {
    return h('div', { class: 'view' }, topbar('Not found', { backTo: '#/' }), h('p', { class: 'empty' }, 'That expense no longer exists.'));
  }

  // Receipt scan hand-off (only once; a reload simply shows an empty form).
  const scan = !existing && params.get('scan') ? takePendingScan() : null;
  const prefill = Object.fromEntries(Object.entries(scan?.prefill ?? {}).filter(([, v]) => v != null && v !== ''));
  // Receipt photo: from this scan, or already stored on the expense.
  const photo = scan?.image ?? existing?.receipt ?? null;
  const photoUrl = photo ? URL.createObjectURL(photo) : null;
  let removePhoto = false;

  const initial = existing
    ? { ...existing, amount: centsToInput(existing.amountCents) }
    : {
        amount: '',
        description: '',
        date: defaultDateFor(state.month),
        categoryId: params.get('cat') || state.categories[0]?.id,
        note: '',
        ...prefill,
      };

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
    const startMonth = monthOf(values.date || defaultDateFor(state.month));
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

    view.replaceChildren(topbar(existing ? 'Edit expense' : 'Add expense', { backTo: '#/' }), scanNotice(), form);
    const photoBlock = receiptBlock(values);
    if (photoBlock) form.insertBefore(photoBlock, form.querySelector('.actions'));
    form.querySelector('[aria-invalid="true"]')?.focus();
  }

  const readForm = () => Object.fromEntries(new FormData(view.querySelector('form')).entries());

  const FIELD_NAMES = { amount: 'total', description: 'store name', date: 'date', category: 'category' };
  function scanNotice() {
    if (!scan) return null;
    if (!scan.ok) {
      return h('div', { class: 'notice notice-error', role: 'alert' },
        h('strong', {}, 'Couldn’t scan the receipt'), h('p', {}, scan.message), h('p', {}, 'Enter the details below instead.'));
    }
    const missed = scan.missing.map((m) => FIELD_NAMES[m] ?? m);
    return h('div', { class: 'notice', role: 'status' },
      h('strong', {}, 'Filled in from your receipt'),
      h('p', {}, 'Check the details, then tap Save.'
        + (missed.length
          ? ` Couldn’t read the ${new Intl.ListFormat('en', { type: 'conjunction' }).format(missed)}, so please fill ${missed.length === 1 ? 'it' : 'them'} in.`
          : '')));
  }

  function receiptBlock(values) {
    if (!photoUrl || removePhoto) return null;
    const img = h('img', { src: photoUrl, alt: 'Receipt photo', class: 'receipt-thumb', onClick: (e) => e.target.classList.toggle('expanded') });
    if (scan) {
      // New scan: the photo is dropped after saving unless the user keeps it.
      const keep = values.keepReceipt === 'on';
      return h('div', { class: 'receipt' }, img,
        h('label', { class: 'check-row' },
          h('input', { type: 'checkbox', name: 'keepReceipt', checked: keep }),
          h('span', {}, 'Keep this receipt photo with the expense', h('small', {}, 'Stored only on this device. Not included in backups.'))));
    }
    return h('div', { class: 'receipt' },
      h('span', { class: 'receipt-label' }, 'Receipt photo'),
      img,
      h('button', { type: 'button', class: 'btn', onClick: async () => {
        const ok = await confirmDialog({ title: 'Remove receipt photo?', message: 'The expense stays; only the photo is removed when you save.', confirmLabel: 'Remove photo', danger: true });
        if (!ok) return;
        removePhoto = true;
        draw(readForm());
      } }, 'Remove photo'));
  }

  async function onSave(ev) {
    ev.preventDefault();
    const values = readForm();
    if (!existing && values.repeats === 'on') return saveAsFixed(values);
    const result = validateExpense(values, state.categories);
    if (result.errors) return draw(values, result.errors);
    if (scan?.image && values.keepReceipt === 'on') result.expense.receipt = scan.image;
    if (existing && removePhoto) result.expense.receipt = null;
    try {
      await saveExpense(result.expense, existing?.id);
      const savedMonth = monthOf(result.expense.date);
      // If it landed outside the month on screen, say where it went.
      toast(`${existing ? 'Updated' : 'Saved'} ${formatCents(result.expense.amountCents)}`
        + (savedMonth !== state.month ? ` to ${monthLabel(savedMonth)}` : ''));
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
    const startMonth = monthOf(values.date || defaultDateFor(state.month));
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
