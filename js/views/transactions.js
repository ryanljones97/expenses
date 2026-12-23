// More → Settings → Transactions: every entry in an editable table, week by
// week, with the calculation it feeds. It reads and writes the same store as
// the rest of the app, so an edit here shows on Summary and the other way round.
import { h, toast, confirmDialog } from '../dom.js';
import {
  state, saveTransaction, deleteEntries, updateFixed, setPaycheck, setIncome, setSetAside,
} from '../store.js';
import { validateExpense, validateIncome } from '../expenses.js';
import { parseCents, centsToInput, formatCents } from '../money.js';
import { savingsProgress, uncountedEntries, weekStart, todayISO, monthLabel } from '../totals.js';
import { topbar, field, categoryPicker, shortDate, partsText } from './ui.js';

const TYPES = { expense: 'Expense', income: 'Variable income', refund: 'Refund' };
let open = null; // week start dates that are unfolded (kept while the app is open)

const signed = (cents) => `${cents < 0 ? '−' : '+'}${formatCents(Math.abs(cents))}`;
const minus = (cents) => (cents > 0 ? `−${formatCents(cents)}` : `${cents < 0 ? '+' : ''}${formatCents(-cents || 0)}`);
const typeOf = (kind, item) => (kind === 'expenses' ? 'expense' : item.categoryId ? 'refund' : 'income');
const byDate = (a, b) => a.date.localeCompare(b.date) || (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
const catName = (id) => state.categories.find((c) => c.id === id)?.name ?? 'Uncategorized';

export function transactionsView() {
  const view = h('div', { class: 'view' });
  let editing = null; // key of the row being edited

  const edit = (key) => { editing = key; draw(); };

  // --- rows ---------------------------------------------------------------

  /** A table row. `editor` given = tapping it swaps in that form. */
  function row({ key, date = '', title, sub, amount, cls = '', editor }) {
    if (editor && editing === key) return h('tr', { class: 'tx-editing' }, h('td', { colspan: '3' }, editor()));
    const text = [title, sub && h('small', {}, sub)];
    return h('tr', { class: `${cls}${editor ? ' tx-tap' : ''}`, onClick: editor ? () => edit(key) : null },
      h('td', { class: 'tx-date' }, date),
      h('td', {}, editor ? h('button', { type: 'button', class: 'tx-name', 'aria-label': `Edit ${title}` }, text) : text),
      h('td', { class: 'tx-amount' }, amount));
  }

  const day = (iso) => shortDate(iso).replace(/^\w+, /, '');

  function entryRow(kind, item, week) {
    const type = typeOf(kind, item);
    const sub = type === 'expense' ? catName(item.categoryId) : type === 'refund' ? `Refund · ${catName(item.categoryId)}` : 'Variable income · straight to savings';
    return row({
      key: `${week}:${kind}:${item.id}`, date: day(item.date), title: item.description, sub,
      amount: type === 'expense' ? minus(item.amountCents) : signed(item.amountCents),
      cls: type === 'expense' ? '' : 'tx-in',
      editor: () => entryForm({ kind, item }),
    });
  }

  const billRow = (f, prefix, amount, sub) => row({
    key: `${prefix}:bill:${f.id}`, title: f.name, sub, amount, editor: () => billForm(f),
  });

  const paySub = () => (state.paycheckCents != null
    ? `Half of ${formatCents(state.paycheckCents)} every 2 weeks`
    : `${formatCents(state.incomeCents)} a month × 12 ÷ 52`);

  const mathRow = (title, amount, cls = 'tx-math', sub) => row({ title, sub, amount, cls });
  const table = (label, ...rows) => h('table', { class: 'tx-table', 'aria-label': label },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Date'), h('th', { scope: 'col' }, 'Item'), h('th', { scope: 'col', class: 'tx-amount' }, 'Amount'))),
    h('tbody', {}, rows));

  // --- editors ------------------------------------------------------------

  /** Shared inline form. body(values, errors) draws the fields; save(values) returns errors or null. */
  function inlineForm({ values, body, save, onDelete }) {
    const wrap = h('div');
    const read = (form) => ({ ...values, ...Object.fromEntries(new FormData(form).entries()) });
    function drawForm(errors = {}) {
      const form = h('form', { class: 'form tx-form', novalidate: true, onSubmit: async (e) => {
        e.preventDefault();
        values = read(form);
        let failed;
        try { failed = await save(values); } catch (err) { failed = { form: err.message }; }
        if (failed) return drawForm(failed);
        editing = null;
        draw();
      } },
        body(values, errors, () => { values = read(form); drawForm(); }),
        errors.form && h('small', { class: 'error', role: 'alert' }, errors.form),
        h('div', { class: 'actions' },
          onDelete && h('button', { type: 'button', class: 'btn danger', onClick: onDelete }, 'Delete'),
          h('button', { type: 'button', class: 'btn', onClick: () => edit(null) }, 'Cancel'),
          h('button', { type: 'submit', class: 'btn primary grow' }, 'Save')));
      wrap.replaceChildren(form);
    }
    drawForm();
    return wrap;
  }

  const moneyInput = (value) => h('input', { name: 'amount', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0.00', value });

  function entryForm({ kind, item, date }) {
    const type = item ? typeOf(kind, item) : 'expense';
    return inlineForm({
      values: item
        ? { type, amount: centsToInput(item.amountCents), description: item.description, date: item.date, categoryId: item.categoryId ?? '', note: item.note ?? '' }
        : { type, amount: '', description: '', date, categoryId: '', note: '' },
      body: (v, err, redraw) => [
        field('Type', h('select', { name: 'type', value: v.type, onChange: redraw }, Object.entries(TYPES).map(([k, t]) => h('option', { value: k }, t)))),
        h('div', { class: 'date-pair' },
          field('Amount ($)', moneyInput(v.amount), err.amount),
          field('Date', h('input', { name: 'date', type: 'date', value: v.date, required: true }), err.date)),
        field('Item', h('input', { name: 'description', type: 'text', maxlength: '80', autocomplete: 'off', value: v.description }), err.description),
        v.type !== 'income' && categoryPicker({ value: v.categoryId, error: err.categoryId, noneLabel: v.categoryId ? null : 'Choose…' }),
      ],
      save: async (v) => {
        const toKind = v.type === 'expense' ? 'expenses' : 'incomes';
        if (v.type === 'refund' && !v.categoryId) return { categoryId: 'Pick the category it was refunded to' };
        const input = v.type === 'income' ? { ...v, categoryId: '' } : v;
        const result = toKind === 'expenses' ? validateExpense(input, state.categories) : validateIncome(input, state.categories);
        if (result.errors) return result.errors;
        await saveTransaction(toKind, result.expense ?? result.income, item && { kind, id: item.id });
        open.add(weekStart(v.date)); // it may have moved to another week
        toast(item ? 'Updated' : 'Added');
        return null;
      },
      onDelete: item && (async () => {
        const ok = await confirmDialog({ title: 'Delete this entry?', message: `${item.description} · ${shortDate(item.date)} · ${formatCents(item.amountCents)}\n\nThis can’t be undone.`, confirmLabel: 'Delete', danger: true });
        if (!ok) return;
        await deleteEntries({ [kind]: [item.id] });
        toast('Entry deleted');
        edit(null);
      }),
    });
  }

  const billForm = (f) => inlineForm({
    values: { amount: centsToInput(f.amountCents), startMonth: f.startMonth },
    body: (v, err) => [
      h('p', { class: 'hint' }, `“${f.name}” is a monthly bill. Changes apply to every week it counts in, past weeks too.`),
      h('div', { class: 'date-pair' },
        field('Every month ($)', moneyInput(v.amount), err.amount),
        field('Counts from', h('input', { name: 'startMonth', type: 'month', value: v.startMonth, max: f.endMonth, placeholder: 'YYYY-MM' }), err.startMonth)),
    ],
    save: async (v) => {
      const cents = parseCents(v.amount);
      if (cents == null || cents <= 0) return { amount: 'Enter an amount like 15.99' };
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(v.startMonth)) return { startMonth: 'Pick a month' };
      if (f.endMonth && v.startMonth > f.endMonth) return { startMonth: `It ended ${monthLabel(f.endMonth)}` };
      await updateFixed(f.id, { amountCents: cents, startMonth: v.startMonth });
      toast(`Updated ${f.name}`);
      return null;
    },
  });

  const amountForm = ({ label, hint, cents, save }) => inlineForm({
    values: { amount: cents ? centsToInput(cents) : '' },
    body: (v, err) => field(label, moneyInput(v.amount), err.amount, hint),
    save: async (v) => {
      const next = parseCents(v.amount === '' ? '0' : v.amount);
      if (next == null || next < 0) return { amount: 'Enter an amount like 500 or 500.00' };
      try { await save(next); } catch (err) { return { amount: err.message }; }
      toast('Updated');
      return null;
    },
  });
  const payForm = () => (state.paycheckCents != null
    ? amountForm({ label: 'Paycheck, every 2 weeks ($)', hint: 'Used for every week, past weeks too.', cents: state.paycheckCents, save: setPaycheck })
    : amountForm({ label: 'Monthly income ($)', hint: 'Used for every week, past weeks too. To enter a biweekly paycheck instead, go to Settings.', cents: state.incomeCents, save: setIncome }));
  const asideForm = () => amountForm({ label: 'Monthly set-aside ($)', hint: 'Split by days across the weeks of each month. It stays in your savings; it only lowers “left to spend”.', cents: state.savingsGoalCents, save: setSetAside });

  // --- sections -----------------------------------------------------------

  function weekSection(w, isCurrent) {
    const s = w.summary;
    const key = w.start;
    const addKey = `${key}:new`;
    const today = todayISO();
    const from = state.startDate > w.start ? state.startDate : w.start;
    const box = h('details', { class: 'card tx-week', open: open.has(key) },
      h('summary', {},
        h('span', { class: 'grow' }, w.label, h('small', {}, `Income ${formatCents(w.income)} − spent ${formatCents(w.spent)}`)),
        h('span', { class: `amount-stack ${w.leftover < 0 ? 'neg-amount' : ''}` }, h('span', { class: 'amount' }, signed(w.leftover)), isCurrent && h('small', {}, 'so far'))),
      s.partialStart && h('p', { class: 'hint tx-note' }, `Tracking started ${shortDate(state.startDate)}, so pay and bills only count from that day.`),
      table(`Transactions for ${w.label}`,
        row({ key: `${key}:pay`, title: state.paycheckCents != null ? 'Paycheck' : 'Regular income', sub: paySub(), amount: signed(s.baseIncome), cls: 'tx-in', editor: payForm }),
        s.fixedItems.map((f) => billRow(f, key, minus(f.periodCents), `${formatCents(f.amountCents)} a month · ${partsText(f.parts)}`)),
        [...s.variableItems.map((e) => ({ ...e, kind: 'expenses' })), ...s.refunds.map((r) => ({ ...r, kind: 'incomes' }))]
          .sort(byDate).map(({ kind, ...item }) => entryRow(kind, item, key)),
        mathRow('Total spent', minus(w.spent)),
        s.savingsGoal > 0 && mathRow('Set-aside', minus(s.savingsGoal), 'tx-math', 'Goes to savings'),
        mathRow('Left to spend', formatCents(s.remaining), 'tx-math tx-result', `${state.paycheckCents != null ? 'Paycheck' : 'Regular income'} − spent${s.savingsGoal > 0 ? ' − set-aside' : ''}`),
        s.savingsGoal > 0 && mathRow('Set-aside', signed(s.savingsGoal), 'tx-in', 'Straight to savings'),
        [...s.extraIncomes].sort(byDate).map((i) => entryRow('incomes', i, key)),
        mathRow('Added to savings', signed(w.leftover), 'tx-math tx-result', 'Left to spend + everything straight to savings'),
        mathRow('Savings so far', formatCents(w.savedAfter), 'tx-math', isCurrent ? 'All weeks, the same as the savings bar' : 'All weeks up to this one')),
      editing === addKey
        ? h('div', { class: 'tx-add' }, entryForm({ date: isCurrent && today < s.end ? today : (from > s.end ? s.end : s.end < today ? s.end : from) }))
        : h('button', { type: 'button', class: 'tx-add-btn', onClick: () => edit(addKey) }, '+ Add to this week'));
    box.addEventListener('toggle', () => { if (box.open) open.add(key); else open.delete(key); });
    return box;
  }

  function outside(title, note, list) {
    const items = [...list.expenses.map((e) => ({ ...e, kind: 'expenses' })), ...list.incomes.map((i) => ({ ...i, kind: 'incomes' }))].sort(byDate);
    if (!items.length) return null;
    return h('section', {},
      h('h2', { class: 'section-title' }, title),
      h('div', { class: 'card tx-week' },
        h('p', { class: 'hint tx-note' }, note),
        table(title, items.map(({ kind, ...item }) => entryRow(kind, item, title)))));
  }

  function draw() {
    const data = {
      startDate: state.startDate, incomeCents: state.incomeCents, paycheckCents: state.paycheckCents, savingsGoalCents: state.savingsGoalCents,
      categories: state.categories, fixed: state.fixed, expenses: state.expenses, incomes: state.incomes,
    };
    const p = savingsProgress(data);
    const weeks = p.current ? [p.current, ...[...p.finished].reverse()] : [];
    open ??= new Set(weeks.slice(0, 2).map((w) => w.start));
    const allOpen = weeks.every((w) => open.has(w.start));
    const { before, later } = uncountedEntries(data);
    const bills = state.fixed.map((f) => billRow(f, 'all', formatCents(f.amountCents),
      `Monthly · from ${monthLabel(f.startMonth)}${f.endMonth ? ` to ${monthLabel(f.endMonth)}` : ''}${f.skips?.length ? ` · ${f.skips.length} skipped` : ''}`));

    const parts = [
      topbar('Transactions', { backTo: '#/settings', subtitle: 'Tap any row to edit it' }),
      h('section', { class: 'card summary' },
        h('div', { class: 'kv' }, h('span', {}, 'Total saved'), h('strong', {}, formatCents(p.saved))),
        h('div', { class: 'kv' }, h('span', {}, 'This week’s part'), h('strong', {}, signed(p.thisWeek))),
        h('p', { class: 'hint' }, 'The same data as Summary. Change it in either place and both update.')),
      h('h2', { class: 'section-title' }, 'Used in every week'),
      h('div', { class: 'card tx-week' }, table('Used in every week',
        row({ key: 'all:pay', title: state.paycheckCents != null ? 'Paycheck' : 'Regular income', sub: state.paycheckCents != null ? 'Every 2 weeks' : 'Monthly', amount: formatCents(state.paycheckCents ?? state.incomeCents), editor: payForm }),
        row({ key: 'all:aside', title: 'Set-aside', sub: 'Monthly', amount: formatCents(state.savingsGoalCents), editor: asideForm }),
        bills)),
      h('div', { class: 'tx-heading' },
        h('h2', { class: 'section-title' }, 'Week by week'),
        weeks.length > 1 && h('button', { type: 'button', class: 'chip', onClick: () => { open = new Set(allOpen ? [] : weeks.map((w) => w.start)); draw(); } }, allOpen ? 'Close all' : 'Open all')),
      weeks.map((w, i) => weekSection(w, i === 0)),
      outside('Later weeks', 'Dated after this week, so not counted yet.', later),
      outside('Before you started tracking', `Dated before ${shortDate(state.startDate)}, so not counted. Change “Tracking since” in Settings to include them.`, before),
    ];
    view.replaceChildren(...parts.flat().filter(Boolean));
    view.querySelector('.tx-form')?.scrollIntoView({ block: 'nearest' });
  }

  draw();
  return view;
}
