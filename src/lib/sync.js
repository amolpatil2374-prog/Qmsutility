// Account sync: which browser-storage keys follow a signed-in user to other devices, and how two
// copies of the same key are combined. Shared by the browser (src/lib/account.js) and the Worker.
// Pure functions only, so the rules are unit-tested in Node.

import { normalize as normalizeWorkspace } from './workspace.js';

// Only these keys are synced. The Pro pass is not: the account hands out a fresh one.
// merge: 'union' keeps items from both copies (matched by id); 'latest' keeps the server copy
// and parks the replaced local copy so it can be restored.
export const SYNC_KEYS = {
  'qmstools.workspace.v1': { label: 'Workspace: parts, characteristics and saved studies', merge: 'union' },
  'qmstools.calibration.v1': { label: 'Calibration register', merge: 'union' },
  'qmstools.brand.v1': { label: 'Report branding (company, logo, document number)', merge: 'latest' },
  'qmstools.8d.v1': { label: '8D report draft', merge: 'latest' },
  'qmstools.8d.layout.v1': { label: '8D layout in use', merge: 'latest' },
  'qmstools.8d-layouts.v1': { label: 'Saved 8D customer layouts', merge: 'union' },
};
export const isSyncKey = (k) => Object.prototype.hasOwnProperty.call(SYNC_KEYS, k);

export const MAX_DOC_BYTES = 1_500_000; // D1 allows 2 MB per value; keep a margin
export const MAX_USER_BYTES = 6_000_000;

// Fast, stable 53-bit string hash (cyrb53). Only used to notice local changes, not for security.
export function hash(str) {
  if (str === null || str === undefined) return '0';
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
const byKey = (a, b, keyOf, newer) => {
  const m = new Map();
  for (const x of a) { const k = keyOf(x); if (k) m.set(k, x); }
  for (const x of b) { const k = keyOf(x); if (!k) continue; const old = m.get(k); m.set(k, old && newer ? newer(old, x) : x); }
  return [...m.values()];
};

/** Combine a local and a server copy of a 'union' key. Both are JSON strings; returns a JSON string. */
export function mergeUnion(key, localStr, serverStr) {
  const L = parse(localStr), S = parse(serverStr);
  if (!L) return serverStr;
  if (!S) return localStr;
  if (key === 'qmstools.workspace.v1') {
    const a = normalizeWorkspace(S), b = normalizeWorkspace(L);
    const later = (x, y) => ((y.updated || y.at || '') >= (x.updated || x.at || '') ? y : x);
    return JSON.stringify(normalizeWorkspace({
      characteristics: byKey(a.characteristics, b.characteristics, (c) => c.id, later),
      history: byKey(a.history, b.history, (e) => e.id, later),
    }));
  }
  if (key === 'qmstools.calibration.v1') {
    const items = byKey(Array.isArray(S.items) ? S.items : [], Array.isArray(L.items) ? L.items : [], (x) => x && (x.id || x.name));
    return JSON.stringify({ version: 1, items });
  }
  if (key === 'qmstools.8d-layouts.v1') {
    const items = byKey(Array.isArray(S) ? S : [], Array.isArray(L) ? L : [], (x) => x && (x.name || x.preset)).slice(-30);
    return JSON.stringify(items);
  }
  return serverStr;
}

/**
 * Decide what to do for one key. Inputs:
 *   local: string|null (browser value), base: { rev, hash } | undefined (state after the last sync
 *   on this device), server: { rev } | undefined (server copy, rev >= 1).
 * Returns one of: 'none' | 'push' | 'pull' | 'merge' | 'delete-server' | 'replace-local'.
 *   'merge' (union keys) and 'replace-local' (latest keys) mean both sides changed: the caller fetches
 *   the server copy, then merges and pushes, or parks the local copy and pulls.
 */
export function plan(key, local, base, server) {
  const mode = SYNC_KEYS[key]?.merge || 'latest';
  const hasLocal = local !== null && local !== undefined;
  if (!server) {
    if (!hasLocal) return 'none';
    return 'push';
  }
  if (!base) { // first sync of this key on this device
    if (!hasLocal) return 'pull';
    return mode === 'union' ? 'merge' : 'replace-local';
  }
  const localChanged = hash(hasLocal ? local : null) !== base.hash;
  const serverChanged = server.rev !== base.rev;
  if (!localChanged && !serverChanged) return 'none';
  if (localChanged && !serverChanged) return hasLocal ? 'push' : 'delete-server';
  if (!localChanged && serverChanged) return 'pull';
  if (!hasLocal) return 'pull';
  return mode === 'union' ? 'merge' : 'replace-local';
}
