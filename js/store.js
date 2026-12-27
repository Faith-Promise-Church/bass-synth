// Saves everything on this device, in IndexedDB, with a copy in localStorage in case one of them is cleared.
const DB = 'bass-synth', KEY = 'state';
const open = () => new Promise((ok, no) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const run = async (mode, f) => { const db = await open(); try { return await new Promise((ok, no) => { const t = db.transaction('kv', mode), r = f(t.objectStore('kv')); t.oncomplete = () => ok(r.result); t.onerror = () => no(t.error); }); } finally { db.close(); } };
export async function load() {
  let a = null, b = null; try { a = await run('readonly', s => s.get(KEY)); } catch { /* fall back */ } try { b = JSON.parse(localStorage.getItem(DB)); } catch { /* fall back */ }
  return a && b ? ((a.saved || 0) >= (b.saved || 0) ? a : b) : a || b;
}
export async function save(state) {
  const s = { ...JSON.parse(JSON.stringify(state)), saved: Date.now() }; let ok = false;
  try { localStorage.setItem(DB, JSON.stringify(s)); ok = true; } catch { /* full or blocked */ }
  try { await run('readwrite', st => st.put(s, KEY)); ok = true; } catch { /* blocked */ } return ok;
}
