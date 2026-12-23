// Boot + hash router.
import { load } from './store.js';
import { h } from './dom.js';
import { mainView } from './views/main.js';
import { categoryView } from './views/category.js';
import { expenseFormView } from './views/expense-form.js';
import { categoriesView } from './views/categories.js';
import { settingsView } from './views/settings.js';
import { fixedListView, fixedFormView } from './views/fixed.js';
import { incomeFormView, incomeListView } from './views/income.js';
import { balancesView, balanceFormView } from './views/balances.js';
import { savingsGoalFormView } from './views/savings.js';
import { entriesView } from './views/entries.js';
import { transactionsView } from './views/transactions.js';

const routes = [
  [/^#\/?$/, () => mainView()],
  [/^#\/category\/([^/?]+)$/, (m) => categoryView(decodeURIComponent(m[1]))],
  [/^#\/expense\/new(?:\?(.*))?$/, (m) => expenseFormView(null, new URLSearchParams(m[1] ?? ''))],
  [/^#\/expense\/([^/?]+)$/, (m) => expenseFormView(decodeURIComponent(m[1]))],
  [/^#\/fixed$/, () => fixedListView()],
  [/^#\/fixed\/new$/, () => fixedFormView(null)],
  [/^#\/fixed\/([^/?]+)$/, (m) => fixedFormView(decodeURIComponent(m[1]))],
  [/^#\/income$/, () => incomeListView()],
  [/^#\/income\/new$/, () => incomeFormView(null)],
  [/^#\/income\/([^/?]+)$/, (m) => incomeFormView(decodeURIComponent(m[1]))],
  [/^#\/savings-goal$/, () => savingsGoalFormView()],
  [/^#\/entries$/, () => entriesView()],
  [/^#\/transactions$/, () => transactionsView()],
  [/^#\/balances$/, () => balancesView()],
  [/^#\/balances\/new$/, () => balanceFormView(null)],
  [/^#\/balances\/([^/?]+)$/, (m) => balanceFormView(decodeURIComponent(m[1]))],
  [/^#\/categories$/, () => categoriesView()],
  [/^#\/settings$/, () => settingsView()],
];

const root = document.getElementById('app');
let lastHash = null;

function render() {
  const hash = location.hash || '#/';
  let view = null;
  for (const [re, make] of routes) {
    const m = hash.match(re);
    if (m) { view = make(m); break; }
  }
  root.replaceChildren(view ?? mainView());

  // highlight the tab for the current section
  const section = ['#/settings', '#/fixed', '#/categories', '#/entries', '#/transactions'].some((p) => hash.startsWith(p)) ? 'more'
    : hash.startsWith('#/balances') ? 'balances'
    : 'home';
  for (const a of document.querySelectorAll('.tabbar a')) {
    a.toggleAttribute('aria-current', a.dataset.tab === section);
  }
  if (hash !== lastHash) window.scrollTo(0, 0);
  lastHash = hash;
  root.querySelector('[autofocus]')?.focus();
}

window.addEventListener('hashchange', render);
window.addEventListener('app:render', render);

// Ask the browser not to evict our data under storage pressure (best effort).
navigator.storage?.persist?.().catch(() => {});

load()
  .then(render)
  .catch((err) => {
    root.textContent = `Couldn’t open on-device storage: ${err?.message ?? err}. Private browsing can block it.`;
  });

// --- offline support -------------------------------------------------------
// Registers the service worker and, when a new version has downloaded, shows
// a bar so the user chooses when to reload (never mid-edit).

function showUpdateBar(worker) {
  if (document.querySelector('.update-bar')) return;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) location.reload();
  });
  document.body.append(h('div', { class: 'update-bar', role: 'status' },
    h('span', {}, 'A new version is ready.'),
    h('button', { class: 'btn primary', onClick: async () => {
      reloading = true;
      // Use whichever version is waiting NOW (the one this bar first saw may
      // have been replaced by a newer one); if none, or nothing happens, reload.
      const reg = await navigator.serviceWorker.getRegistration().catch(() => null);
      const waiting = reg?.waiting ?? worker;
      if (waiting && waiting.state !== 'redundant') waiting.postMessage('SKIP_WAITING');
      else location.reload();
      setTimeout(() => location.reload(), 3000);
    } }, 'Reload')));
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js');
      if (reg.waiting && navigator.serviceWorker.controller) showUpdateBar(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        worker?.addEventListener('statechange', () => {
          // "installed" with an existing controller = an update, not the first install.
          if (worker.state === 'installed' && navigator.serviceWorker.controller) showUpdateBar(worker);
        });
      });
      // Installed apps can stay open for days; look for updates when reopened.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    } catch {
      // No offline support (e.g. plain http on a LAN address). The app still works.
    }
  });
}
