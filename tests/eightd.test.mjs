import test from 'node:test';
import assert from 'node:assert/strict';
import { DISCIPLINES, emptyReport, progress, normalizeReport, toSheetRows } from '../src/lib/eightd.js';
import { EXAMPLE_8D } from '../src/lib/eightd-example.js';
import { writeXlsx, readXlsx } from '../src/lib/xlsx.js';

// Disciplines D0-D8 as listed by ASQ: https://asq.org/quality-resources/eight-disciplines-8d
test('has the nine disciplines D0 to D8 in order', () => {
  assert.deepEqual(DISCIPLINES.map((d) => d.title.slice(0, 2)), ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8']);
});

test('empty report has nothing complete', () => {
  assert.equal(progress(emptyReport()).done, 0);
});

test('example report is complete', () => {
  const p = progress(normalizeReport(EXAMPLE_8D));
  assert.equal(p.done, 9, p.missing.join(', '));
});

test('D6 is not complete while an action has no done date', () => {
  const r = normalizeReport(EXAMPLE_8D);
  r.actions[1].done = '';
  assert.equal(progress(r).steps.d6, false);
});

test('normalizeReport tolerates old or damaged drafts', () => {
  const r = normalizeReport({ meta: { title: 5 }, team: [null, { name: 'X', extra: 'y' }], d4: { whys: ['a'] }, bogus: 1 });
  assert.equal(r.meta.title, '5');
  assert.deepEqual(r.team, [{ name: 'X', role: '', dept: '', contact: '' }]);
  assert.equal(r.d4.whys.length, 5);
  assert.equal(r.bogus, undefined);
});

test('Excel export contains every discipline and survives a round trip', async () => {
  const sheet = toSheetRows(normalizeReport(EXAMPLE_8D));
  const { sheets } = await readXlsx(writeXlsx([{ name: '8D report', ...sheet }]));
  const firstCol = sheets[0].rows.map((r) => r[0]);
  for (const d of DISCIPLINES) assert.ok(firstCol.includes(d.title), d.title);
  assert.ok(sheets[0].rows.some((r) => r[1] === EXAMPLE_8D.d2.statement));
});
