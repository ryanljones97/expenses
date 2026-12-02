// Manage categories: add, rename, reorder, delete (with reassignment).
import { h, refresh, pickDialog, confirmDialog, alertDialog, toast } from '../dom.js';
import { state, addCat, renameCat, moveCat, deleteCat } from '../store.js';
import { usageCount } from '../categories.js';
import { topbar, moreTabs } from './ui.js';

async function attempt(fn) {
  try {
    await fn();
    return true;
  } catch (err) {
    await alertDialog({ title: 'Couldn’t do that', message: err.message });
    return false;
  } finally {
    refresh();
  }
}

async function onDelete(cat) {
  const used = usageCount(state.expenses, cat.id, state.fixed);
  if (state.categories.length <= 1) return alertDialog({ title: 'Can’t delete', message: 'You need at least one category.' });

  if (used === 0) {
    if (!(await confirmDialog({ title: `Delete “${cat.name}”?`, message: 'Nothing uses this category.', confirmLabel: 'Delete', danger: true }))) return;
    if (await attempt(() => deleteCat(cat.id))) toast(`Deleted ${cat.name}`);
    return;
  }

  const others = state.categories.filter((c) => c.id !== cat.id);
  const target = await pickDialog({
    title: `Delete “${cat.name}”?`,
    message: `${used} expense${used === 1 ? ' uses' : 's use'} this category (all months, including fixed monthly ones). Move them to:`,
    label: 'New category',
    options: others.map((c) => ({ value: c.id, label: c.name })),
    value: (others.find((c) => c.name.toLowerCase() === 'other') ?? others[0]).id,
    confirmLabel: 'Move & delete',
    danger: true,
  });
  if (!target) return;
  const targetName = state.categories.find((c) => c.id === target)?.name;
  if (await attempt(() => deleteCat(cat.id, target))) toast(`Moved ${used} to ${targetName}`);
}

export function categoriesView() {
  const cats = state.categories;

  const rows = cats.map((cat, i) => {
    const input = h('input', {
      type: 'text', value: cat.name, maxlength: '40', 'aria-label': `Rename ${cat.name}`, enterkeyhint: 'done',
      onChange: (e) => attempt(() => renameCat(cat.id, e.target.value)),
      onKeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
    });
    const used = usageCount(state.expenses, cat.id, state.fixed);
    return h('li', { class: 'cat-row' },
      h('div', { class: 'grow' }, input, h('small', {}, used === 1 ? '1 item' : `${used} items`)),
      h('button', { class: 'icon-btn', 'aria-label': `Move ${cat.name} up`, disabled: i === 0, onClick: () => attempt(() => moveCat(cat.id, -1)) }, '↑'),
      h('button', { class: 'icon-btn', 'aria-label': `Move ${cat.name} down`, disabled: i === cats.length - 1, onClick: () => attempt(() => moveCat(cat.id, 1)) }, '↓'),
      h('button', { class: 'icon-btn danger', 'aria-label': `Delete ${cat.name}`, onClick: () => onDelete(cat) }, '✕'));
  });

  const newName = h('input', { type: 'text', name: 'name', placeholder: 'New category', maxlength: '40', 'aria-label': 'New category name', enterkeyhint: 'done' });
  const addForm = h('form', { class: 'add-row card', onSubmit: async (e) => {
    e.preventDefault();
    if (await attempt(() => addCat(newName.value))) toast('Category added');
  } }, newName, h('button', { type: 'submit', class: 'btn primary' }, 'Add'));

  return h('div', { class: 'view' },
    topbar('More'),
    moreTabs('categories'),
    h('p', { class: 'section-lead' }, 'Tap a name to rename it. ↑ ↓ change the order on the Summary tab.'),
    h('ul', { class: 'list card' }, rows),
    addForm);
}
