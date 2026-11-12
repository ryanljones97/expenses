// Scan flow: photo → shrink → send to Anthropic → open a pre-filled Add expense
// form. Nothing is saved until the user taps Save on that form.
import { h, confirmDialog } from '../dom.js';
import { state } from '../store.js';
import { scanReceipt, ScanError } from '../scan.js';
import { todayISO } from '../totals.js';

const MAX_EDGE = 1568; // larger images are downscaled by the API anyway
const JPEG_QUALITY = 0.85;

// Hand-off to the expense form (consumed once).
let pending = null;
export function takePendingScan() {
  const p = pending;
  pending = null;
  return p;
}

/** Downscale and re-encode as JPEG. Returns { blob, base64 }. */
async function prepareImage(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new ScanError('That image format isn’t supported here. Try a JPEG or PNG, or take a photo.');
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
  if (!blob) throw new ScanError('Couldn’t process that photo. Try another one.');
  const base64 = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  return { blob, base64 };
}

/** Full-screen "Reading receipt…" with a Cancel button. */
function busyOverlay(onCancel) {
  const dlg = h('dialog', { class: 'dialog scan-busy' },
    h('div', { class: 'spinner', 'aria-hidden': 'true' }),
    h('h2', {}, 'Reading receipt…'),
    h('p', {}, 'Sending the photo to Anthropic. This usually takes a few seconds.'),
    h('button', { type: 'button', class: 'btn', onClick: onCancel }, 'Cancel'));
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); onCancel(); });
  document.body.append(dlg);
  dlg.showModal();
  return () => { if (dlg.open) dlg.close(); dlg.remove(); };
}

async function runScan(file, categoryId) {
  const controller = new AbortController();
  const close = busyOverlay(() => controller.abort());
  let image = null;
  const cancelled = () => controller.signal.aborted;
  try {
    image = await prepareImage(file);
    if (cancelled()) return;
    const today = todayISO();
    const { prefill, missing } = await scanReceipt({
      apiKey: state.apiKey, imageBase64: image.base64, mediaType: 'image/jpeg',
      categories: state.categories, today, signal: controller.signal,
    });
    if (cancelled()) return;
    pending = { prefill: { categoryId, ...prefill }, missing, image: image.blob, ok: true };
  } catch (err) {
    // User cancelled: stay where they are. (Checked directly, in case the
    // photo step or the network didn't stop on the abort signal.)
    if (err?.name === 'AbortError' || cancelled()) return;
    const message = err instanceof ScanError ? err.message : 'Something went wrong while scanning. Enter it manually.';
    pending = { prefill: { categoryId }, missing: [], image: image?.blob ?? null, ok: false, message };
  } finally {
    close();
  }
  location.hash = '#/expense/new?scan=1';
}

/**
 * Open the camera / photo picker and scan the chosen image.
 * Must be called straight from a tap (no awaits before input.click()),
 * or phones block the picker.
 */
export function startScan({ categoryId } = {}) {
  if (!state.apiKey) {
    confirmDialog({
      title: 'Add an API key to scan',
      message: 'Receipt scanning uses your own Anthropic API key. Add one in More → Settings.',
      confirmLabel: 'Open Settings',
    }).then((go) => { if (go) location.hash = '#/settings'; });
    return;
  }
  // No `capture` attribute, so phones offer both the camera and the photo library.
  const input = h('input', { type: 'file', accept: 'image/*', class: 'visually-hidden' });
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.remove();
    if (file) runScan(file, categoryId);
  });
  document.body.append(input);
  input.click();
}

/** The round camera button that sits next to "+ Add expense". */
export function scanButton({ categoryId } = {}) {
  return h('button', { type: 'button', class: 'fab-scan', 'aria-label': 'Scan receipt', title: 'Scan receipt', onClick: () => startScan({ categoryId }) },
    h('span', { class: 'icon-camera', 'aria-hidden': 'true' }));
}
