// More → Settings → Delete entries: pick a date range (and which kinds of
// entries), then delete one line item at a time with ✕, or all that match.
import { h, toast, refresh, confirmDialog } from '../dom.js';
import { state, deleteEntries } from '../store.js';
import { entriesBetween } from '../backup.js';
import { formatCents } from '../money.js';
import { addDays, todayISO } from '../totals.js';
import { topbar, deletableRow, shortDate } from './ui.js';

// Filter choices stay put while you move around the app (not saved).
const filter = { from: '', to: '', kinds: { expenses: true, incomes: true, balances: true } };
const SHOW_MAX = 200;

const KIND = {
  expenses: { label: 'Expenses', one: 'expense', many: 'expenses' },
  incomes: { label: 'Income & refunds', one: 'income/refund entry', many: 'income/refund entries' },
  balances: { label: 'Balances', one: 'balance entry', many: 'balance entries' },
};
const plural = (n, k) => `${n} ${n === 1 ? KIND[k].one : KIND[k].many}`;

function rangeText() {
  if (filter.from && filter.to) return filter.from === filter.to ? `on ${shortDate(filter.from)}` : `from ${shortDate(filter.from)} to ${shortDate(filter.to)}`;
  if (filter.from) return `from ${shortDate(filter.from)} on`;
  if (filter.to) return `up to ${shortDate(filter.to)}`;
  return 'from any date';
}

/** The matching entries as list rows, newest first. */
function rowsFor(sel) {
  const cat = (id) => state.categories.find((c) => c.id === id)?.name ?? 'Uncategorized';
  const rows = [
    ...sel.expenses.map((e) => ({
      kind: 'expenses', id: e.id, date: e.date, href: `#/expense/${encodeURIComponent(e.id)}`,
      title: e.description, sub: `Expense · ${cat(e.categoryId)}`, amount: formatCents(e.amountCents),
    })),
    ...sel.incomes.map((i) => ({
      kind: 'incomes', id: i.id, date: i.date, href: `#/income/${encodeURIComponent(i.id)}`,
      title: i.description, sub: i.categoryId ? `Refund · ${cat(i.categoryId)}` : 'Extra income',
      amount: `${i.categoryId ? '−' : '+'}${formatCents(i.amountCents)}`, green: true,
    })),
    ...sel.balances.map((b) => ({
      kind: 'balances', id: b.id, date: b.date, href: `#/balances/${encodeURIComponent(b.id)}`,
      title: 'Balances', sub: `Checking ${formatCents(b.checkingCents)} · Savings ${formatCents(b.savingsCents)}`,
      amount: formatCents(b.checkingCents + b.savingsCents),
    })),
  ];
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

export function entriesView() {
  const all = entriesBetween(state, filter.from, filter.to);
  const sel = {
    expenses: filter.kinds.expenses ? all.expenses : [],
    incomes: filter.kinds.incomes ? all.incomes : [],
    balances: filter.kinds.balances ? all.balances : [],
  };
  const total = sel.expenses.length + sel.incomes.length + sel.balances.length;
  const rows = rowsFor(sel);

  const dateInput = (key, label) => h('label', { class: 'field' }, h('span', {}, label),
    h('input', {
      type: 'date', value: filter[key], max: todayISO(),
      onChange: (e) => { filter[key] = e.target.value; refresh(); },
    }));
  const kindChip = (k) => h('label', { class: 'kind-chip' },
    h('input', { type: 'checkbox', checked: filter.kinds[k], onChange: (e) => { filter.kinds[k] = e.target.checked; refresh(); } }),
    h('span', {}, `${KIND[k].label} (${all[k].length})`));

  const controls = h('section', { class: 'card form entries-filter' },
    h('div', { class: 'date-pair' }, dateInput('from', 'From'), dateInput('to', 'To')),
    h('p', { class: 'hint' }, 'Leave From or To empty for no limit. Both dates are included.'),
    h('div', { class: 'quick-ranges' },
      state.startDate && h('button', { type: 'button', class: 'chip', onClick: () => { filter.from = ''; filter.to = addDays(state.startDate, -1); refresh(); } },
        `Before ${shortDate(state.startDate).replace(/^\w+, /, '')}`),
      (filter.from || filter.to) && h('button', { type: 'button', class: 'chip', onClick: () => { filter.from = ''; filter.to = ''; refresh(); } }, 'Any date')),
    h('div', { class: 'kind-chips' }, Object.keys(KIND).map(kindChip)));

  const list = rows.length
    ? h('ul', { class: 'list card' }, rows.slice(0, SHOW_MAX).map((r) => deletableRow(
        h('a', { class: 'row', href: r.href },
          h('span', { class: 'grow' }, r.title, h('small', {}, `${shortDate(r.date)} · ${r.sub}`)),
          h('span', { class: r.green ? 'amount income-amount' : 'amount' }, r.amount)),
        {
          label: `Delete ${r.title} from ${shortDate(r.date)}`,
          confirm: { title: 'Delete this entry?', message: `${r.title} · ${shortDate(r.date)} · ${r.amount}\n\nThis can’t be undone.` },
          onDelete: async () => { await deleteEntries({ [r.kind]: [r.id] }); toast('Entry deleted'); refresh(); },
        })))
    : h('p', { class: 'empty' }, `No entries ${rangeText()}.`);

  const deleteAll = total > 0 && h('button', {
    type: 'button', class: 'btn danger delete-all',
    onClick: async () => {
      const parts = Object.keys(KIND).filter((k) => sel[k].length).map((k) => plural(sel[k].length, k));
      const ok = await confirmDialog({
        title: `Delete ${total} entr${total === 1 ? 'y' : 'ies'}?`,
        danger: true,
        confirmLabel: 'Delete all',
        message: `Permanently deletes ${new Intl.ListFormat('en', { type: 'conjunction' }).format(parts)} ${rangeText()}.`
          + '\n\nFixed expenses, categories and settings aren’t touched.\n\nThis can’t be undone. Export a backup first if you might want them back.',
      });
      if (!ok) return;
      await deleteEntries({ expenses: sel.expenses.map((x) => x.id), incomes: sel.incomes.map((x) => x.id), balances: sel.balances.map((x) => x.id) });
      toast(`Deleted ${total} entr${total === 1 ? 'y' : 'ies'}`);
      refresh();
    },
  }, `Delete all ${total} shown…`);

  return h('div', { class: 'view' },
    topbar('Delete entries', { backTo: '#/settings', subtitle: `${total} entr${total === 1 ? 'y' : 'ies'} ${rangeText()}` }),
    controls,
    deleteAll,
    rows.length > SHOW_MAX && h('p', { class: 'hint' }, `Showing the newest ${SHOW_MAX}. “Delete all” includes every match.`),
    list);
}
