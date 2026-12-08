import test from 'node:test';
import assert from 'node:assert/strict';
import { makeD1 } from './helpers/fakes.mjs';
import { route } from '../worker/index.js';
import { sha256, POLICY_VERSION } from '../worker/http.js';
import { plan, mergeUnion, hash, SYNC_KEYS } from '../src/lib/sync.js';
import { syncOnce, hasLocalChanges, PARKED_KEY, restoreParked } from '../src/lib/account.js';
import { createWorkspace } from '../src/lib/workspace.js';

class MemStorage {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

const ORIGIN = 'https://qmstools.flow360.tech';
async function world() {
  const env = { DB: makeD1(), GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's' };
  const t = '2026-12-08T10:00:00.000Z';
  await env.DB.prepare("INSERT INTO users (id, google_sub, email, name, created_at, last_seen_at, consent_at, consent_version, sync_enabled) VALUES ('u_1', 'g1', 'a@example.com', 'A', ?, ?, ?, ?, 1)").bind(t, t, t, POLICY_VERSION).run();
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, 'u_1', ?, '2027-01-01T00:00:00.000Z')").bind(await sha256('token-token-token-token-1'), t).run();
  const call = async (method, path, body) => {
    const res = await route(new Request(ORIGIN + path, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { cookie: '__Host-qt_sid=token-token-token-token-1', origin: ORIGIN } }), env, { now: () => new Date(t) });
    return { status: res.status, data: await res.json() };
  };
  const device = () => { const storage = new MemStorage(); const pulled = new Set(); return { storage, sync: () => syncOnce({ storage, call, userId: 'u_1', pulledThisPage: pulled }) }; };
  return { env, call, device };
}

test('plan: what one device does for each combination of changes', () => {
  const k = 'qmstools.brand.v1', u = 'qmstools.workspace.v1';
  assert.equal(plan(k, null, undefined, undefined), 'none');
  assert.equal(plan(k, '{"a":1}', undefined, undefined), 'push', 'first sign-in uploads local data');
  assert.equal(plan(k, null, undefined, { rev: 3 }), 'pull', 'new device downloads');
  assert.equal(plan(k, '{"a":1}', undefined, { rev: 3 }), 'replace-local');
  assert.equal(plan(u, '{"a":1}', undefined, { rev: 3 }), 'merge');
  const base = { rev: 3, hash: hash('{"a":1}') };
  assert.equal(plan(k, '{"a":1}', base, { rev: 3 }), 'none');
  assert.equal(plan(k, '{"a":2}', base, { rev: 3 }), 'push');
  assert.equal(plan(k, '{"a":1}', base, { rev: 4 }), 'pull');
  assert.equal(plan(k, '{"a":2}', base, { rev: 4 }), 'replace-local');
  assert.equal(plan(u, '{"a":2}', base, { rev: 4 }), 'merge');
  assert.equal(plan(k, null, base, { rev: 3 }), 'delete-server', 'cleared on this device');
});

test('workspace merge keeps characteristics and studies from both devices, newest wins per id', () => {
  const a = { version: 1, characteristics: [{ id: 'c1', part: 'P1', name: 'Bore', updated: '2026-12-01' }], history: [{ id: 'h1', tool: 'cpk', at: '2026-12-01T00:00:00Z', title: 'A' }] };
  const b = { version: 1, characteristics: [{ id: 'c1', part: 'P1', name: 'Bore dia', updated: '2026-12-05' }, { id: 'c2', part: 'P2', name: 'OD' }], history: [{ id: 'h2', tool: 'oee', at: '2026-12-02T00:00:00Z', title: 'B' }] };
  const m = JSON.parse(mergeUnion('qmstools.workspace.v1', JSON.stringify(a), JSON.stringify(b)));
  assert.deepEqual(m.characteristics.map((c) => [c.id, c.name]).sort(), [['c1', 'Bore dia'], ['c2', 'OD']]);
  assert.deepEqual(m.history.map((h) => h.id), ['h2', 'h1'], 'newest first');
  const cal = JSON.parse(mergeUnion('qmstools.calibration.v1', JSON.stringify({ items: [{ id: 'G1' }] }), JSON.stringify({ items: [{ id: 'G2' }, { id: 'G1', name: 'x' }] })));
  assert.deepEqual(cal.items.map((i) => i.id).sort(), ['G1', 'G2']);
});

test('first sign-in uploads this browser\'s data; a second device receives it', async () => {
  const w = await world();
  const laptop = w.device();
  const ws = createWorkspace(laptop.storage);
  ws.saveCharacteristic({ part: 'P-1001', name: 'Bore diameter', unit: 'mm', lsl: 9.95, usl: 10.05 });
  ws.addEntry({ tool: 'cpk', title: 'Cpk study 1', summary: { cpk: 1.41 } });
  laptop.storage.setItem('qmstools.brand.v1', JSON.stringify({ company: 'Acme Castings' }));
  const r1 = await laptop.sync();
  assert.equal(r1.ok, true);
  assert.equal(w.env.DB.rows('SELECT key FROM docs').length, 2);
  assert.equal(hasLocalChanges(laptop.storage, 'u_1'), false);

  const phone = w.device();
  const r2 = await phone.sync();
  assert.deepEqual(r2.changed.sort(), ['qmstools.brand.v1', 'qmstools.workspace.v1']);
  assert.equal(createWorkspace(phone.storage).history()[0].title, 'Cpk study 1');
});

test('edits on two devices: workspaces merge, branding keeps the server copy and parks the local one', async () => {
  const w = await world();
  const a = w.device(), b = w.device();
  createWorkspace(a.storage).addEntry({ tool: 'cpk', title: 'from A' });
  a.storage.setItem('qmstools.brand.v1', '{"company":"A Ltd"}');
  await a.sync();
  await b.sync();
  createWorkspace(a.storage).addEntry({ tool: 'oee', title: 'second from A' });
  createWorkspace(b.storage).addEntry({ tool: 'ppm', title: 'from B' });
  a.storage.setItem('qmstools.brand.v1', '{"company":"A Ltd v2"}');
  b.storage.setItem('qmstools.brand.v1', '{"company":"B Ltd"}');
  await a.sync();
  const rb = await b.sync();
  assert.equal(rb.ok, true);
  const titles = createWorkspace(b.storage).history().map((e) => e.title).sort();
  assert.deepEqual(titles, ['from A', 'from B', 'second from A']);
  assert.equal(b.storage.getItem('qmstools.brand.v1'), '{"company":"A Ltd v2"}');
  assert.equal(JSON.parse(b.storage.getItem(PARKED_KEY))['qmstools.brand.v1'].data, '{"company":"B Ltd"}');
  assert.equal(restoreParked('qmstools.brand.v1', b.storage), true);
  await b.sync();
  await a.sync();
  assert.equal(a.storage.getItem('qmstools.brand.v1'), '{"company":"B Ltd"}', 'restored copy wins after the next sync');
  assert.deepEqual(createWorkspace(a.storage).history().map((e) => e.title).sort(), titles);
});

test('clearing data on one device clears it on the account', async () => {
  const w = await world();
  const a = w.device(), b = w.device();
  a.storage.setItem('qmstools.8d.v1', '{"title":"Leak"}');
  await a.sync(); await b.sync();
  a.storage.removeItem('qmstools.8d.v1');
  await a.sync();
  assert.equal(w.env.DB.rows("SELECT * FROM docs WHERE key = 'qmstools.8d.v1'").length, 0);
});

test('every synced key is listed with a plain-English label', () => {
  for (const [k, v] of Object.entries(SYNC_KEYS)) { assert.match(k, /^qmstools\./); assert.ok(v.label.length > 5); }
});
