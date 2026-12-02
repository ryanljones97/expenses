// Settings: income, savings goal, backup/export. (API key arrives in Phase 3.)
import { h, toast, refresh, confirmDialog, alertDialog } from '../dom.js';
import { state, setIncome, setSavingsGoal, snapshot, markBackedUp, replaceAll } from '../store.js';
import { parseCents, centsToInput, formatCents } from '../money.js';
import { buildBackup, parseBackup, buildCsv } from '../backup.js';
import { todayISO } from '../totals.js';
import { topbar, field, moreTabs } from './ui.js';

/** A one-field money form. save(cents) may throw to show an error. */
function moneyForm({ label, hint, button, initialCents, save, done }) {
  const wrap = h('div');
  function draw(value, error) {
    const input = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0.00', value });
    const form = h('form', { class: 'form card', novalidate: true, onSubmit: async (e) => {
      e.preventDefault();
      const cents = parseCents(input.value === '' ? '0' : input.value);
      if (cents == null || cents < 0) return draw(input.value, 'Enter an amount like 500 or 500.00');
      try {
        await save(cents);
      } catch (err) {
        return draw(input.value, err.message);
      }
      toast(done(cents));
      draw(cents ? centsToInput(cents) : '');
    } },
      field(label, input, error, hint),
      h('button', { type: 'submit', class: 'btn primary' }, button));
    wrap.replaceChildren(form);
  }
  draw(initialCents ? centsToInput(initialCents) : '');
  return wrap;
}

/**
 * Hand a file to the user. On phones, the share sheet ("Save to Files",
 * AirDrop, email to yourself...) is far more reliable than a download link,
 * especially in an installed iOS app. Returns false if the user cancelled.
 */
async function saveFile(name, type, text) {
  const file = new File([text], name, { type });
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      // Share failed for another reason: fall back to a download.
    }
  }
  const url = URL.createObjectURL(file);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}

async function exportJson() {
  const text = JSON.stringify(buildBackup(snapshot()), null, 2);
  if (await saveFile(`expenses-backup-${todayISO()}.json`, 'application/json', text)) {
    await markBackedUp();
    toast('Backup exported');
    refresh();
  }
}

async function exportCsv() {
  if (await saveFile(`expenses-${todayISO()}.csv`, 'text/csv', buildCsv(snapshot()))) toast('Spreadsheet exported');
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

async function importFile(file) {
  if (!file) return;
  try {
    if (file.size > 20 * 1024 * 1024) throw new Error('That file is too large to be a backup.');
    const data = parseBackup(await file.text());
    const from = data.exportedAt ? ` from ${new Date(data.exportedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}` : '';
    const ok = await confirmDialog({
      title: 'Replace all data?',
      danger: true,
      confirmLabel: 'Replace',
      message: `This replaces ALL data on this device with the backup${from}.\n\n`
      + `Backup: ${plural(data.expenses.length, 'expense')}, ${data.fixed.length} fixed, ${plural(data.categories.length, 'category', 'categories')}, income ${formatCents(data.incomeCents)}.\n`
      + `This device now: ${plural(state.expenses.length, 'expense')}, ${state.fixed.length} fixed.\n\n`
      + 'This can’t be undone. Export a backup first if unsure.',
    });
    if (!ok) return;
    await replaceAll(data);
    toast('Backup restored');
    refresh();
  } catch (err) {
    await alertDialog({ title: 'Couldn’t import', message: `${err.message}\n\nNothing was changed.` });
  }
}

function backupSection() {
  const fileInput = h('input', {
    type: 'file', accept: 'application/json,.json', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true',
    onChange: (e) => { importFile(e.target.files[0]); e.target.value = ''; },
  });
  const last = state.lastBackupAt
    ? `Last backup: ${new Date(state.lastBackupAt).toLocaleDateString('en-US', { dateStyle: 'medium' })}`
    : 'No backup yet';

  return h('section', { class: 'card note backup' },
    h('h2', {}, 'Backup & export'),
    h('p', {}, 'Your data lives only in this browser on this device. Clearing browser data or losing the phone loses it, so export a backup now and then.'),
    h('p', { class: state.lastBackupAt ? 'backup-last' : 'backup-last none' }, last),
    h('div', { class: 'stack-buttons' },
      h('button', { type: 'button', class: 'btn primary', onClick: exportJson }, 'Export backup (.json)'),
      h('button', { type: 'button', class: 'btn', onClick: () => fileInput.click() }, 'Import backup…'),
      h('button', { type: 'button', class: 'btn', onClick: exportCsv }, 'Export spreadsheet (.csv)')),
    h('small', { class: 'hint' }, 'Import replaces everything on this device. The CSV is for spreadsheets and can’t be imported.'),
    fileInput);
}

export function settingsView() {
  return h('div', { class: 'view' },
    topbar('More'),
    moreTabs('settings'),
    moneyForm({
      label: 'Monthly income ($)',
      hint: 'The same amount is used for every month.',
      button: 'Save income',
      initialCents: state.incomeCents,
      save: setIncome,
      done: (c) => `Income set to ${formatCents(c)}`,
    }),
    moneyForm({
      label: 'Monthly savings goal ($)',
      hint: 'Set aside every month. Your “left to spend” is income minus this. Leave blank or 0 for no goal.',
      button: 'Save goal',
      initialCents: state.savingsGoalCents,
      save: setSavingsGoal,
      done: (c) => (c ? `Savings goal set to ${formatCents(c)}` : 'Savings goal removed'),
    }),
    backupSection(),
    h('section', { class: 'card note' },
      h('h2', {}, 'Privacy'),
      h('p', {}, 'Everything you enter is stored only on this device, in this browser. There are no accounts, no servers and no analytics. The app never sends anything anywhere.')));
}
