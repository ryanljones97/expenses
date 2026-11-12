// Shared bits of UI used by several views.
import { h, back, toast, refresh } from '../dom.js';
import { currentMonth, shiftMonth, monthLabel } from '../totals.js';
import { state, addCat } from '../store.js';
import { alphabetical } from '../categories.js';
import { scanButton } from './scan.js';

export function topbar(title, { backTo, subtitle } = {}) {
  return h('header', { class: 'topbar' },
    backTo && h('button', { class: 'icon-btn', 'aria-label': 'Back', onClick: () => back(backTo) }, '‹'),
    h('div', { class: 'topbar-title' }, h('h1', {}, title), subtitle && h('p', {}, subtitle)));
}

/** Thumb-reachable bottom-right actions: scan a receipt, or add an expense by hand. */
export function addButton(href = '#/expense/new', { categoryId } = {}) {
  return h('div', { class: 'fab-group' },
    scanButton({ categoryId }),
    h('a', { class: 'fab', href }, h('span', { 'aria-hidden': 'true' }, '+'), ' Add expense'));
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
export function categoryPicker({ value, error }) {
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
      h('label', { for: 'f-category' }, 'Category'),
      select,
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

/**
 * Month header: ‹ November 2026 › with a "This month" chip when away from today.
 * Tapping the title opens the native month picker where the browser has one.
 */
export function monthNav() {
  const setMonth = (m) => { if (m && m !== state.month) { state.month = m; refresh(); } };
  const isCurrent = state.month === currentMonth();

  const title = h('div', { class: 'month-title' }, h('h1', {}, monthLabel(state.month)));
  if (monthInputSupported) {
    // Invisible native input laid over the title: tap = OS month wheel.
    title.append(h('input', {
      type: 'month', class: 'month-input', value: state.month, 'aria-label': 'Choose month', required: true,
      onChange: (e) => setMonth(e.target.value),
      onClick: (e) => { try { e.target.showPicker?.(); } catch { /* not allowed here; native tap still works */ } },
    }));
    title.querySelector('h1').append(h('span', { class: 'caret', 'aria-hidden': 'true' }, ' ▾'));
  }

  return h('header', { class: 'topbar month-nav' },
    h('button', { class: 'icon-btn', 'aria-label': 'Previous month', onClick: () => setMonth(shiftMonth(state.month, -1)) }, '‹'),
    title,
    h('button', { class: 'icon-btn', 'aria-label': 'Next month', onClick: () => setMonth(shiftMonth(state.month, 1)) }, '›'),
    !isCurrent && h('button', { class: 'chip', onClick: () => setMonth(currentMonth()) }, 'This month'));
}

/** Segmented control at the top of the "More" tab. */
export function moreTabs(active) {
  const tab = (key, href, label) => h('a', { href, class: 'seg-tab', 'aria-current': active === key ? 'page' : null }, label);
  return h('nav', { class: 'seg-tabs', 'aria-label': 'More sections' },
    tab('settings', '#/settings', 'Settings'),
    tab('fixed', '#/fixed', 'Fixed expenses'));
}
