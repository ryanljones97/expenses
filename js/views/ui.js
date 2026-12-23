// Shared bits of UI used by several views.
import { h, back, toast, refresh, confirmDialog } from '../dom.js';
import { periodRange, periodLabel, shiftPeriod, isCurrentPeriod, todayISO, PERIODS } from '../totals.js';
import { state, addCat, setPeriod } from '../store.js';
import { alphabetical } from '../categories.js';
import { formatCents } from '../money.js';

export function topbar(title, { backTo, subtitle } = {}) {
  return h('header', { class: 'topbar' },
    backTo && h('button', { class: 'icon-btn', 'aria-label': 'Back', onClick: () => back(backTo) }, '‹'),
    h('div', { class: 'topbar-title' }, h('h1', {}, title), subtitle && h('p', {}, subtitle)));
}

/** Thumb-reachable bottom-right "+ Add expense" button. */
export function addButton(href = '#/expense/new') {
  return h('div', { class: 'fab-group' },
    h('a', { class: 'fab', href }, h('span', { 'aria-hidden': 'true' }, '+'), ' Add expense'));
}

/**
 * Small round + in the bottom corner. Tapping it opens a sheet with
 * "Add expense" and "Add income" (extra income, not your main source).
 */
export function addMenuButton() {
  return h('div', { class: 'fab-group' },
    h('button', { type: 'button', class: 'fab-plus', 'aria-label': 'Add', 'aria-haspopup': 'dialog', onClick: openAddSheet },
      h('span', { 'aria-hidden': 'true' }, '+')));
}

function openAddSheet() {
  const go = (hash) => { close(); location.hash = hash; };
  const option = (hash, icon, title, sub) => h('button', { type: 'button', class: 'sheet-option', onClick: () => go(hash) },
    h('span', { class: `sheet-icon ${icon}`, 'aria-hidden': 'true' }, icon === 'expense' ? '−' : '+'),
    h('span', { class: 'grow' }, h('strong', {}, title), h('small', {}, sub)),
    h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'));
  const dlg = h('dialog', { class: 'sheet', 'aria-label': 'Add' },
    h('div', { class: 'sheet-options' },
      option('#/expense/new', 'expense', 'Add expense', 'Something you spent'),
      option('#/income/new', 'income', 'Add income', 'Extra income, not your main source')),
    h('button', { type: 'button', class: 'btn sheet-cancel', onClick: () => close() }, 'Cancel'));
  function close() { if (dlg.open) dlg.close(); dlg.remove(); }
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  // Tap outside the sheet (on the backdrop) closes it.
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  dlg.showModal();
}

export function field(label, input, error, hint) {
  const id = input.id || `f-${Math.random().toString(36).slice(2, 8)}`;
  input.id = id;
  if (error) input.setAttribute('aria-invalid', 'true');
  return h('div', { class: 'field' },
    h('label', { for: id }, label),
    input,
    hint && h('small', { class: 'hint' }, hint),
    error && h('small', { class: 'error', role: 'alert' }, error));
}

export function shortDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

/**
 * Category drop-down (A–Z) with a "+ New category…" option that opens an
 * inline add row right below it. The <select> is named "categoryId" so the
 * surrounding form's FormData picks it up.
 */
export function categoryPicker({ value, error, noneLabel = null, label = 'Category', hint = null }) {
  const NEW = '__new__';
  let current = value;
  let adding = false;
  let addError = '';
  let draft = '';
  const wrap = h('div', { class: 'field' });

  async function add() {
    try {
      const created = await addCat(draft);
      current = created.id;
      adding = false;
      draft = '';
      addError = '';
      draw();
      toast(`Added ${created.name}`);
    } catch (err) {
      addError = err.message;
      draw();
    }
  }

  function draw() {
    const select = h('select', {
      id: 'f-category', name: 'categoryId', value: current,
      'aria-invalid': error ? 'true' : null,
      onChange: (e) => {
        if (e.target.value === NEW) {
          adding = true;
          addError = '';
          draft = '';
          draw();
        } else {
          current = e.target.value;
        }
      },
    },
    noneLabel && h('option', { value: '' }, noneLabel),
    alphabetical(state.categories).map((c) => h('option', { value: c.id }, c.name)),
    h('option', { value: NEW }, '+ New category…'));

    const input = adding && h('input', {
      type: 'text', maxlength: '40', placeholder: 'New category name', value: draft,
      'aria-label': 'New category name', enterkeyhint: 'done', 'aria-invalid': addError ? 'true' : null,
      onInput: (e) => { draft = e.target.value; },
      // Enter adds the category instead of submitting the whole form.
      onKeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } },
    });

    // (replaceChildren would print "undefined"/"false", so drop empty parts)
    wrap.replaceChildren(...[
      h('label', { for: 'f-category' }, label),
      select,
      hint && h('small', { class: 'hint' }, hint),
      error && h('small', { class: 'error', role: 'alert' }, error),
      adding && h('div', { class: 'inline-add' },
        h('div', { class: 'inline-add-row' },
          input,
          h('button', { type: 'button', class: 'btn primary', onClick: add }, 'Add'),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Cancel new category', onClick: () => { adding = false; draw(); } }, '✕')),
        addError && h('small', { class: 'error', role: 'alert' }, addError)),
    ].filter(Boolean));
    if (input) queueMicrotask(() => input.focus());
  }

  draw();
  return wrap;
}

const monthInputSupported = (() => {
  const i = document.createElement('input');
  i.setAttribute('type', 'month');
  return i.type === 'month';
})();

/** "7 of 31 days in Dec", or for a week across two months "Nov $173.33 (2 of 30 days) + Dec $419.35 (5 of 31 days)". */
export function partsText(parts) {
  const mon = (m) => new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1, 1).toLocaleDateString('en-US', { month: 'short' });
  if (parts.length === 1) return `${parts[0].days} of ${parts[0].dim} days in ${mon(parts[0].month)}`;
  return parts.map((p) => `${mon(p.month)} ${formatCents(p.cents)} (${p.days} of ${p.dim} days)`).join(' + ');
}

/** The week, month or year currently on screen. */
export const viewRange = () => periodRange(state.period, state.anchor);

const PERIOD_WORD = { week: 'week', month: 'month', year: 'year' };
export const periodWord = () => PERIOD_WORD[state.period];

/** Week | Month | Year switch. */
export function periodToggle() {
  const tab = (kind, label) => h('button', {
    type: 'button', class: 'seg-tab', 'aria-pressed': state.period === kind ? 'true' : 'false',
    onClick: () => { if (state.period !== kind) { setPeriod(kind); refresh(); } },
  }, label);
  return h('div', { class: 'seg-tabs period-toggle', role: 'group', 'aria-label': 'Show by' },
    PERIODS.map((k) => tab(k, k[0].toUpperCase() + k.slice(1))));
}

/**
 * Header: ‹ November 2026 › (or a week / year), with a "This …" chip when away
 * from today. In month view, tapping the title opens the native month picker.
 */
export function periodNav() {
  const kind = state.period;
  const go = (anchor) => { state.anchor = anchor; refresh(); };
  const range = viewRange();

  const title = h('div', { class: 'month-title' }, h('h1', { class: kind === 'week' ? 'week-label' : null }, periodLabel(range)));
  if (kind === 'month' && monthInputSupported) {
    // Invisible native input laid over the title: tap = OS month wheel.
    title.append(h('input', {
      type: 'month', class: 'month-input', value: range.month, 'aria-label': 'Choose month', required: true,
      onChange: (e) => { if (e.target.value) go(`${e.target.value}-01`); },
      onClick: (e) => { try { e.target.showPicker?.(); } catch { /* not allowed here; native tap still works */ } },
    }));
    title.querySelector('h1').append(h('span', { class: 'caret', 'aria-hidden': 'true' }, ' ▾'));
  }

  return h('header', { class: 'topbar month-nav' },
    h('button', {
      class: 'icon-btn', 'aria-label': `Previous ${kind}`,
      // Nothing to see before tracking started.
      disabled: !!state.startDate && range.start <= state.startDate,
      onClick: () => go(shiftPeriod(kind, state.anchor, -1)),
    }, '‹'),
    title,
    h('button', { class: 'icon-btn', 'aria-label': `Next ${kind}`, onClick: () => go(shiftPeriod(kind, state.anchor, 1)) }, '›'),
    !isCurrentPeriod(kind, state.anchor) && h('button', { class: 'chip', onClick: () => go(todayISO()) }, `This ${kind}`));
}

/**
 * A list row with a ✕ button at the end. `link` is the main row (an <a> or <div>);
 * onDelete runs after the user confirms (confirm: { title, message, confirmLabel }).
 */
export function deletableRow(link, { label, confirm, onDelete }) {
  return h('li', { class: 'row-line' },
    link,
    h('button', {
      type: 'button', class: 'icon-btn row-del', 'aria-label': label,
      onClick: async () => {
        const ok = confirm ? await confirmDialog({ danger: true, confirmLabel: 'Delete', ...confirm }) : true;
        if (ok) await onDelete();
      },
    }, '✕'));
}

/** Segmented control at the top of the "More" tab. */
export function moreTabs(active) {
  const tab = (key, href, label) => h('a', { href, class: 'seg-tab', 'aria-current': active === key ? 'page' : null }, label);
  return h('nav', { class: 'seg-tabs', 'aria-label': 'More sections' },
    tab('settings', '#/settings', 'Settings'),
    tab('fixed', '#/fixed', 'Fixed expenses'),
    tab('categories', '#/categories', 'Categories'));
}
