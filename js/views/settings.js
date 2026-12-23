// Settings: income, savings goal, backup/export. (API key arrives in Phase 3.)
import { h, toast, refresh, confirmDialog, alertDialog } from '../dom.js';
import { state, setIncome, setPaycheck, setSetAside, snapshot, markBackedUp, replaceAll, setStartDate, setSavingsTarget } from '../store.js';
import { parseCents, centsToInput, formatCents } from '../money.js';
import { buildBackup, parseBackup, buildCsv, buildWeeklyCsv } from '../backup.js';
import { todayISO, paycheckToMonthly } from '../totals.js';
import { shortDate } from './ui.js';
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

async function exportWeekly() {
  if (await saveFile(`expenses-weekly-${todayISO()}.csv`, 'text/csv', buildWeeklyCsv(snapshot()))) toast('Weekly summary exported');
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
      h('button', { type: 'button', class: 'btn', onClick: exportWeekly }, 'Export weekly summary (.csv)'),
      h('button', { type: 'button', class: 'btn', onClick: exportCsv }, 'Export every entry (.csv)')),
    h('small', { class: 'hint' }, 'Import replaces everything on this device. The CSV files are for spreadsheets and can’t be imported.'),
    fileInput);
}

/** Regular pay: every 2 weeks (per paycheck) or monthly. */
function payForm() {
  const wrap = h('div');
  const isSet = state.incomeCents > 0;
  let biweekly = state.paycheckCents != null || !isSet; // new users start on biweekly
  const saved = () => (state.paycheckCents != null) === biweekly;
  const initial = () => {
    if (!state.incomeCents) return '';
    if (biweekly) return centsToInput(state.paycheckCents ?? Math.round((state.incomeCents * 12) / 26));
    return centsToInput(state.incomeCents);
  };
  function draw(value, error) {
    const input = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0.00', value });
    const tab = (on, label) => h('button', { type: 'button', class: 'seg-tab', 'aria-pressed': biweekly === on ? 'true' : 'false',
      onClick: () => { if (biweekly !== on) { biweekly = on; draw(initial()); } } }, label);
    const hint = biweekly
      ? 'Take-home pay per paycheck. Each week counts half a paycheck, so weeks between paydays aren’t empty.'
      : 'The same amount is used for every month.';
    wrap.replaceChildren(h('form', { class: 'form card', novalidate: true, onSubmit: async (e) => {
      e.preventDefault();
      const cents = parseCents(input.value === '' ? '0' : input.value);
      if (cents == null || cents < 0) return draw(input.value, 'Enter an amount like 2000 or 2000.00');
      try {
        await (biweekly ? setPaycheck(cents) : setIncome(cents));
      } catch (err) {
        return draw(input.value, err.message);
      }
      toast(biweekly ? `Paycheck: ${formatCents(cents)} every 2 weeks` : `Income set to ${formatCents(cents)} a month`);
      draw(cents ? centsToInput(cents) : '');
    } },
      h('div', { class: 'seg-tabs period-toggle pay-toggle', role: 'group', 'aria-label': 'How often you’re paid' }, tab(true, 'Every 2 weeks'), tab(false, 'Monthly')),
      field(biweekly ? 'Paycheck ($)' : 'Monthly income ($)', input, error, hint),
      isSet && !saved() && h('p', { class: 'hint' }, 'Filled in from your current income. Change it to your actual amount, then save.'),
      biweekly && saved() && state.paycheckCents > 0 && h('p', { class: 'hint' }, `That’s ${formatCents(Math.round(state.paycheckCents / 2))} a week, or ${formatCents(paycheckToMonthly(state.paycheckCents))} in an average month.`),
      h('button', { type: 'submit', class: 'btn primary' }, biweekly ? 'Save paycheck' : 'Save income')));
  }
  draw(initial());
  return wrap;
}

/** When tracking started: nothing monthly counts before it, and savings count from it. */
function startDateForm() {
  const wrap = h('div');
  function draw(error) {
    const input = h('input', { type: 'date', value: state.startDate ?? todayISO(), max: todayISO(), required: true });
    wrap.replaceChildren(h('form', { class: 'form card', novalidate: true, onSubmit: async (e) => {
      e.preventDefault();
      try {
        await setStartDate(input.value);
      } catch (err) {
        return draw(err.message);
      }
      toast(`Tracking since ${shortDate(state.startDate)}`);
      draw();
    } },
      field('Tracking since', input, error, 'The week you started using the app. It moves to that week’s Sunday so the first week counts in full. Earlier weeks and months don’t count your pay or bills, and your savings bar counts from this day.'),
      h('button', { type: 'submit', class: 'btn primary' }, 'Save date')));
  }
  draw();
  return wrap;
}

export function settingsView() {
  return h('div', { class: 'view' },
    topbar('More'),
    moreTabs('settings'),
    h('a', { class: 'card row', href: '#/transactions' },
      h('span', { class: 'grow' }, 'Transactions', h('small', {}, 'Edit every entry and see the math, week by week')),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')),
    payForm(),
    moneyForm({
      label: 'Monthly set-aside ($)',
      hint: 'Put aside every month before you budget. Weeks take their share by days; a week across two months takes some from each. It goes straight to savings and comes out of “left to spend”. Leave blank or 0 for none.',
      button: 'Save set-aside',
      initialCents: state.savingsGoalCents,
      save: setSetAside,
      done: (c) => (c ? `Set-aside: ${formatCents(c)} a month` : 'Set-aside removed'),
    }),
    moneyForm({
      label: 'Savings goal ($)',
      hint: 'The total you’re working toward, shown as a bar at the top of Summary. Leave blank or 0 to just track what you’ve kept.',
      button: 'Save goal',
      initialCents: state.savingsTargetCents,
      save: setSavingsTarget,
      done: (c) => (c ? `Savings goal set to ${formatCents(c)}` : 'Savings goal removed'),
    }),
    startDateForm(),
    backupSection(),
    h('a', { class: 'card row', href: '#/entries' },
      h('span', { class: 'grow' }, 'Delete entries', h('small', {}, 'By date range, or one line item at a time')),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')),
    h('section', { class: 'card note' },
      h('h2', {}, 'Privacy'),
      h('p', {}, 'Everything you enter is stored only on this device, in this browser. There are no accounts, no servers and no analytics. The app never sends anything anywhere.')));
}
