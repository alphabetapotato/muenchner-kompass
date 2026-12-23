// Everything personal lives in this phone's IndexedDB. Nothing is sent anywhere.
const NAMES = ['kv', 'walks', 'streets', 'cards'];
let db;
const wrap = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

export async function open() {
  const r = indexedDB.open('muenchner-kompass', 1);
  r.onupgradeneeded = () => NAMES.forEach((n) => r.result.createObjectStore(n));
  db = await wrap(r);
  db.onversionchange = () => db.close();
}
const os = (n, mode) => db.transaction(n, mode).objectStore(n);
export const get = (n, k) => wrap(os(n).get(k));
export const put = (n, k, v) => wrap(os(n, 'readwrite').put(v, k));
export const del = (n, k) => wrap(os(n, 'readwrite').delete(k));
export async function all(n) {
  const s = os(n);
  const [k, v] = await Promise.all([wrap(s.getAllKeys()), wrap(s.getAll())]);
  return k.map((key, i) => [key, v[i]]);
}

const defaults = () => ({ xp: 0, guess: true, dark: false, fog: true, transit: false, hoods: false, learnt: [], totals: {}, lastBackup: 0, walksSinceBackup: 0, places: true, visited: {}, done: {}, home: null, trips: {}, drills: {}, intro: false, packs: [], clues: false, daily: null, days: [], hunt: [], stamps: {} });
export const S = defaults();
export async function loadState() { Object.assign(S, defaults(), await get('kv', 'state')); }
export const save = () => put('kv', 'state', { ...S });

export async function exportAll() {
  const out = { app: 'muenchner-kompass', format: 1, date: new Date().toISOString() };
  for (const n of NAMES) out[n] = await all(n);
  return JSON.stringify(out);
}
export async function importAll(text) {
  const d = JSON.parse(text);
  if (d.app !== 'muenchner-kompass' || d.format !== 1 || !NAMES.every((n) => Array.isArray(d[n]))) throw new Error('This is not a Münchner Kompass backup.');
  const tx = db.transaction(NAMES, 'readwrite'); // all or nothing
  for (const n of NAMES) { const s = tx.objectStore(n); s.clear(); d[n].forEach(([k, v]) => s.put(v, k)); }
  await new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => no(tx.error); });
  await loadState();
}
