import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkspace, normalize, STORAGE_KEY, MAX_HISTORY, label } from '../src/lib/workspace.js';

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
}

test('characteristics are saved, persisted and reloaded', () => {
  const s = memoryStorage();
  const ws = createWorkspace(s);
  const r = ws.saveCharacteristic({ part: 'P-1001', name: 'Bore diameter', unit: 'mm', lsl: '9.94', usl: '10.06', minIndex: '1.67' });
  assert.equal(r.ok, true);
  assert.equal(r.characteristic.lsl, 9.94);
  const again = createWorkspace(s);
  assert.equal(again.characteristics().length, 1);
  assert.equal(label(again.characteristics()[0]), 'P-1001 · Bore diameter (mm)');
});

test('characteristic validation', () => {
  const ws = createWorkspace(memoryStorage());
  assert.equal(ws.saveCharacteristic({ part: '', name: '' }).ok, false);
  assert.equal(ws.saveCharacteristic({ part: 'A', lsl: 5, usl: 4 }).ok, false);
});

test('updating keeps the id and created time', () => {
  const ws = createWorkspace(memoryStorage());
  const { characteristic: c } = ws.saveCharacteristic({ part: 'A', name: 'Length' });
  const { characteristic: u } = ws.saveCharacteristic({ id: c.id, usl: 12 });
  assert.equal(u.id, c.id); assert.equal(u.created, c.created); assert.equal(u.usl, 12); assert.equal(u.part, 'A');
  assert.equal(ws.characteristics().length, 1);
});

test('history: newest first, filtered, capped', () => {
  const ws = createWorkspace(memoryStorage());
  ws.addEntry({ tool: 'cpk', charId: 'c1', title: 'a', at: '2026-01-01T00:00:00Z', summary: { cpk: 1.2 } });
  ws.addEntry({ tool: 'cpk', charId: 'c2', title: 'b', at: '2026-02-01T00:00:00Z' });
  ws.addEntry({ tool: 'oee', title: 'c' });
  assert.equal(ws.history({ tool: 'cpk' }).length, 2);
  assert.equal(ws.history({ charId: 'c1' })[0].summary.cpk, 1.2);
  for (let i = 0; i < MAX_HISTORY + 5; i++) ws.addEntry({ tool: 'x' });
  assert.equal(ws.history().length, MAX_HISTORY);
});

test('removing a characteristic unlinks or deletes its history', () => {
  const ws = createWorkspace(memoryStorage());
  const { characteristic: c } = ws.saveCharacteristic({ part: 'A' });
  ws.addEntry({ tool: 'cpk', charId: c.id });
  ws.removeCharacteristic(c.id);
  assert.equal(ws.history()[0].charId, null);
  const { characteristic: d } = ws.saveCharacteristic({ part: 'B' });
  ws.addEntry({ tool: 'cpk', charId: d.id });
  ws.removeCharacteristic(d.id, { withHistory: true });
  assert.equal(ws.history().length, 1);
});

test('backup round trip, merge and replace', () => {
  const a = createWorkspace(memoryStorage());
  a.saveCharacteristic({ part: 'A' }); a.addEntry({ tool: 'cpk', title: 'one' });
  const file = a.exportBackup();
  const b = createWorkspace(memoryStorage());
  b.saveCharacteristic({ part: 'B' });
  const r = b.importBackup(file);
  assert.equal(r.ok, true);
  assert.equal(b.characteristics().length, 2);
  b.importBackup(file); // same ids again: no duplicates
  assert.equal(b.characteristics().length, 2);
  b.importBackup(file, { mode: 'replace' });
  assert.deepEqual(b.characteristics().map((c) => c.part), ['A']);
  assert.equal(b.importBackup('not json').ok, false);
  assert.equal(b.importBackup('{"foo":1}').ok, false);
});

test('damaged storage or blocked storage does not throw', () => {
  const s = memoryStorage(); s.setItem(STORAGE_KEY, '{broken');
  assert.equal(createWorkspace(s).characteristics().length, 0);
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('quota'); } };
  const ws = createWorkspace(blocked);
  assert.equal(ws.saveCharacteristic({ part: 'A' }).ok, false);
  assert.equal(ws.available, false);
  assert.equal(createWorkspace(null).available, false);
});

test('normalize drops junk', () => {
  const n = normalize({ characteristics: [null, { part: 'A', lsl: 'x' }, {}], history: [{ tool: '' }, { tool: 'cpk', summary: [1] }] });
  assert.equal(n.characteristics.length, 1); assert.equal(n.characteristics[0].lsl, null);
  assert.equal(n.history.length, 1); assert.deepEqual(n.history[0].summary, {});
});
