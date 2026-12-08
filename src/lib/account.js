// Browser side of QMS Tools accounts: session check, sync of browser data with the account,
// Pro pass from the account, and tools-used counts. Signed-out visitors never call the server:
// everything here starts only when the readable "qt_in" cookie says a session exists.
import { SYNC_KEYS, plan, hash, mergeUnion } from './sync.js';

export const META_KEY = 'qmstools.sync.v1';
export const PARKED_KEY = 'qmstools.sync.parked.v1';

export const hasSession = () => { try { return /(?:^|;\s*)qt_in=1/.test(document.cookie); } catch { return false; } };

export async function api(method, path, body, { fetchImpl = globalThis.fetch?.bind(globalThis), headers = {} } = {}) {
  const init = { method, credentials: 'same-origin', headers: { ...headers } };
  if (body !== undefined) {
    if (body instanceof Uint8Array || body instanceof Blob || body instanceof ArrayBuffer) init.body = body;
    else { init.body = JSON.stringify(body); init.headers['content-type'] = 'application/json'; }
  }
  let res;
  try { res = await fetchImpl(path, init); } catch { return { status: 0, data: { message: 'You appear to be offline.' } }; }
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json().catch(() => ({})) : res;
  return { status: res.status, data };
}

let mePromise = null;
/** The signed-in account ({ user, pro, receipts, usage, files }) or null. Cached for this page. */
export function getMe({ fresh = false } = {}) {
  if (!hasSession()) return Promise.resolve(null);
  if (!mePromise || fresh) mePromise = api('GET', '/api/me').then((r) => (r.status === 200 ? r.data : null));
  return mePromise;
}

const readJSON = (storage, k) => { try { return JSON.parse(storage.getItem(k) || 'null'); } catch { return null; } };
const writeJSON = (storage, k, v) => { try { storage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

/** True when some synced key differs from what was last synced on this device. */
export function hasLocalChanges(storage, userId) {
  const meta = readJSON(storage, META_KEY);
  if (!meta || meta.user !== userId) return true;
  return Object.keys(SYNC_KEYS).some((k) => {
    const v = storage.getItem(k), base = meta.keys[k];
    return base ? hash(v) !== base.hash : v !== null;
  });
}

/**
 * One sync pass over every synced key. `call(method, path, body)` returns { status, data }.
 * `pulledThisPage`: keys already replaced on this page; a later local save of a union key is merged
 * with the server copy rather than overwriting it (the page may have been showing older data).
 * Returns { ok, changed: [keys updated locally], errors: [{ key, message }] }.
 */
export async function syncOnce({ storage, call, userId, pulledThisPage = new Set(), now = () => new Date() }) {
  let meta = readJSON(storage, META_KEY);
  if (!meta || meta.user !== userId || typeof meta.keys !== 'object') meta = { user: userId, keys: {} };
  const list = await call('GET', '/api/sync');
  if (list.status !== 200) return { ok: false, status: list.status, message: list.data?.message, changed: [], errors: [] };
  const server = Object.fromEntries((list.data.docs || []).map((d) => [d.key, { rev: d.rev }]));
  const changed = [], errors = [];
  const set = (k, v) => { try { storage.setItem(k, v); return true; } catch { errors.push({ key: k, message: 'Browser storage is full.' }); return false; } };
  const remember = (k, rev, value) => { if (rev) meta.keys[k] = { rev, hash: hash(value) }; else delete meta.keys[k]; writeJSON(storage, META_KEY, meta); };
  const fetchServer = async (k) => { const r = await call('GET', `/api/sync/${encodeURIComponent(k)}`); return r.status === 200 ? r.data : null; };
  const push = async (k, value, baseRev) => {
    const r = await call('PUT', `/api/sync/${encodeURIComponent(k)}`, { data: value, baseRev });
    if (r.status === 200) { server[k] = { rev: r.data.rev }; remember(k, r.data.rev, value); return 'ok'; }
    if (r.status === 409) { server[k] = r.data.rev ? { rev: r.data.rev } : undefined; return 'conflict'; }
    errors.push({ key: k, message: r.data?.message || `Sync failed (${r.status})` });
    return 'error';
  };

  for (const k of Object.keys(SYNC_KEYS)) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const local = storage.getItem(k);
      let action = plan(k, local, meta.keys[k], server[k]);
      if (action === 'push' && server[k] && pulledThisPage.has(k) && SYNC_KEYS[k].merge === 'union') action = 'merge';
      if (action === 'none') break;
      if (action === 'push') { if ((await push(k, local, server[k] ? server[k].rev : 0)) === 'conflict') continue; break; }
      if (action === 'delete-server') {
        const r = await call('DELETE', `/api/sync/${encodeURIComponent(k)}`, { baseRev: server[k].rev });
        if (r.status === 200) { delete server[k]; remember(k, 0); break; }
        if (r.status === 409) { server[k] = r.data.rev ? { rev: r.data.rev } : undefined; continue; }
        errors.push({ key: k, message: r.data?.message || 'Sync failed' }); break;
      }
      const s = await fetchServer(k);
      if (!s) { delete server[k]; continue; }
      server[k] = { rev: s.rev };
      if (action === 'pull' || (action === 'replace-local' && local === s.data)) {
        if (local !== s.data) { if (!set(k, s.data)) break; changed.push(k); pulledThisPage.add(k); }
        remember(k, s.rev, s.data); break;
      }
      if (action === 'replace-local') {
        const parked = readJSON(storage, PARKED_KEY) || {};
        parked[k] = { data: local, at: now().toISOString() };
        writeJSON(storage, PARKED_KEY, parked);
        if (!set(k, s.data)) break;
        changed.push(k); pulledThisPage.add(k); remember(k, s.rev, s.data); break;
      }
      if (action === 'merge') {
        const merged = mergeUnion(k, local, s.data);
        if (merged !== local) { if (!set(k, merged)) break; changed.push(k); }
        if (merged === s.data) { remember(k, s.rev, merged); break; }
        if ((await push(k, merged, s.rev)) === 'conflict') continue;
        break;
      }
    }
  }
  return { ok: errors.length === 0, changed: [...new Set(changed)], errors };
}

/** Restore a local copy that sync replaced (kept under PARKED_KEY). */
export function parkedCopies(storage = globalThis.localStorage) { return readJSON(storage, PARKED_KEY) || {}; }
export function restoreParked(key, storage = globalThis.localStorage) {
  const p = parkedCopies(storage);
  if (!p[key]) return false;
  storage.setItem(key, p[key].data);
  delete p[key];
  writeJSON(storage, PARKED_KEY, p);
  return true;
}

let pageState = null;
/** Starts background sync for this page. Resolves after the first pass. */
export async function startSync(me, { onChange } = {}) {
  if (!me || !me.user.syncEnabled || !me.user.consentCurrent) return null;
  const storage = globalThis.localStorage;
  const pulledThisPage = new Set();
  let running = null;
  const run = () => (running ||= syncOnce({ storage, call: api, userId: me.user.id, pulledThisPage })
    .then((r) => { if (r.changed.length && onChange) onChange(r.changed); pageState = { ...r, at: new Date() }; window.dispatchEvent(new CustomEvent('qmstools:synced', { detail: r })); return r; })
    .finally(() => { running = null; }));
  const first = await run();
  setInterval(() => { if (hasLocalChanges(storage, me.user.id)) run(); }, 15000);
  setInterval(run, 300000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') run(); });
  window.addEventListener('storage', (e) => { if (e.key && SYNC_KEYS[e.key]) run(); });
  return first;
}
export const lastSync = () => pageState;

export async function signOut({ clearLocal = false } = {}) {
  await api('POST', '/api/auth/logout');
  try {
    localStorage.removeItem(META_KEY);
    if (clearLocal) for (const k of [...Object.keys(SYNC_KEYS), PARKED_KEY, 'qmstools.pro.v1']) localStorage.removeItem(k);
  } catch { /* ignore */ }
  mePromise = null;
}

export function recordUsage(tool) {
  if (!hasSession() || !tool) return;
  api('POST', '/api/usage', { tool });
}
