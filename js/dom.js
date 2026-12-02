// Tiny DOM helpers. Text is always inserted as text (never innerHTML).

/** h('a', { href: '#/', class: 'x', onClick: fn }, 'child', [more]) */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  let value;
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') value = v; // set after children so <select> can match an option
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  if (value !== undefined) el.value = value;
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Like h(), for SVG elements (attributes only; text via a string child). */
export function svg(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) el.setAttribute(k, v);
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

// --- navigation ---------------------------------------------------------

let navigatedInApp = false;
window.addEventListener('hashchange', () => { navigatedInApp = true; });

export const go = (hash) => { location.hash = hash; };

/** Go back within the app, or home if the page was opened directly. */
export function back(fallback = '#/') {
  if (navigatedInApp && history.length > 1) history.back();
  else location.replace(fallback);
}

export const refresh = () => window.dispatchEvent(new Event('app:render'));

// --- dialogs ------------------------------------------------------------

// Our own modal dialogs. Native confirm()/alert() are NOT used: some browsers
// and embedded/installed-app views silently suppress them (confirm() then
// returns false instantly, so nothing happens when you tap Delete).

/**
 * Generic modal. buttons: [{ label, value, kind: 'primary'|'danger'|undefined }].
 * Resolves to the value of the button pressed, or null on Escape/backdrop.
 */
function openDialog({ title, message, body, buttons }) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'dialog' },
      h('form', { method: 'dialog' },
        h('h2', {}, title),
        message && String(message).split('\n\n').map((para) => h('p', {}, para)),
        body,
        h('div', { class: 'actions' },
          buttons.map((b) => h('button', { value: b.value, class: b.kind ? `btn ${b.kind}` : 'btn' }, b.label)))));
    // Resolve straight from the button press / Escape rather than the async
    // 'close' event, which some browsers don't deliver reliably.
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (dlg.open) dlg.close();
      dlg.remove();
      resolve(result);
    };
    dlg.addEventListener('submit', (e) => {
      e.preventDefault();
      finish(e.submitter?.value ?? null);
    });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); finish(null); });
    dlg.addEventListener('close', () => finish(null));
    document.body.append(dlg);
    dlg.showModal();
    // Start focus on the safe choice (Cancel), not the destructive one.
    dlg.querySelector('button')?.focus();
  });
}

/**
 * Several choices. choices: [{ label, value, kind }]. A Cancel button is added first.
 * Resolves to the chosen value, or null.
 */
export async function choiceDialog({ title, message, choices }) {
  const result = await openDialog({ title, message, buttons: [{ label: 'Cancel', value: 'cancel' }, ...choices] });
  return result === 'cancel' ? null : result;
}

/** Yes/no question. Resolves true only if the confirm button was pressed. */
export async function confirmDialog({ title, message, confirmLabel = 'OK', cancelLabel = 'Cancel', danger = false }) {
  const result = await openDialog({
    title,
    message,
    buttons: [
      { label: cancelLabel, value: 'cancel' },
      { label: confirmLabel, value: 'ok', kind: danger ? 'danger' : 'primary' },
    ],
  });
  return result === 'ok';
}

/** Message with a single OK button. */
export async function alertDialog({ title, message }) {
  await openDialog({ title, message, buttons: [{ label: 'OK', value: 'ok', kind: 'primary' }] });
}

/** Modal with a <select>. Resolves to the chosen value, or null if cancelled. */
export async function pickDialog({ title, message, label, options, value, confirmLabel = 'OK', danger = false }) {
  const select = h('select', { id: 'pick-select', value }, options.map((o) => h('option', { value: o.value }, o.label)));
  const result = await openDialog({
    title,
    message,
    body: h('label', { class: 'field', for: 'pick-select' }, h('span', {}, label), select),
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: confirmLabel, value: 'ok', kind: danger ? 'danger' : 'primary' },
    ],
  });
  return result === 'ok' ? select.value : null;
}

/** Brief non-blocking message at the bottom of the screen. */
export function toast(text) {
  document.querySelector('.toast')?.remove();
  const el = h('div', { class: 'toast', role: 'status' }, text);
  document.body.append(el);
  setTimeout(() => el.remove(), 2500);
}
