// Minimal promise wrapper around IndexedDB. Everything stays on this device.
const DB_NAME = 'expense-tracker';
// Upgrades only ever ADD stores; existing data is never touched or cleared.
// v2: 'fixed' (monthly fixed expenses). v3: 'incomes' (extra income), 'balances'.
const DB_VERSION = 3;

let dbPromise;

function open() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      const has = (name) => db.objectStoreNames.contains(name);
      if (!has('settings')) db.createObjectStore('settings', { keyPath: 'key' });
      if (!has('categories')) db.createObjectStore('categories', { keyPath: 'id' });
      if (!has('expenses')) db.createObjectStore('expenses', { keyPath: 'id' }).createIndex('date', 'date');
      if (!has('fixed')) db.createObjectStore('fixed', { keyPath: 'id' });
      if (!has('incomes')) db.createObjectStore('incomes', { keyPath: 'id' });
      if (!has('balances')) db.createObjectStore('balances', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

const request = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

export async function getAll(store) {
  const db = await open();
  return request(db.transaction(store).objectStore(store).getAll());
}

export async function getSetting(key, fallback) {
  const db = await open();
  const row = await request(db.transaction('settings').objectStore('settings').get(key));
  return row ? row.value : fallback;
}

/**
 * Apply several changes in ONE transaction (all or nothing).
 * ops: { storeName: { clear?: true, put?: [obj], del?: [id] } }
 */
export async function write(ops) {
  const db = await open();
  const stores = Object.keys(ops);
  const tx = db.transaction(stores, 'readwrite');
  for (const name of stores) {
    const os = tx.objectStore(name);
    const { clear, put = [], del = [] } = ops[name];
    if (clear) os.clear();
    for (const obj of put) os.put(obj);
    for (const id of del) os.delete(id);
  }
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const setSetting = (key, value) => write({ settings: { put: [{ key, value }] } });
