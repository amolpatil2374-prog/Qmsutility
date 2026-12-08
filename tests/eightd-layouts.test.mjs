import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeReport, toSheetRows, DISCIPLINES } from '../src/lib/eightd.js';
import { EXAMPLE_8D } from '../src/lib/eightd-example.js';
import { makeLayout, normalizeLayout, isDefaultLayout, layoutProgress, PRESETS } from '../src/lib/eightd-layouts.js';
import { eightdWorkbook } from '../src/lib/exports.js';
import { readXlsx, setBrand } from '../src/lib/xlsx.js';

const custom = () => {
  const l = makeLayout('initial');
  l.name = 'Customer A response'; l.customer = 'Customer A'; l.docTitle = 'Problem solving: first response';
  l.fields = ['Supplier code', 'Customer 8D number'];
  l.sections.find((s) => s.id === 'd3').label = 'Immediate containment';
  return normalizeLayout(l);
};

test('presets include the right disciplines', () => {
  const ids = (k) => makeLayout(k).sections.filter((s) => s.include && s.id !== 'meta').map((s) => s.id);
  assert.equal(ids('full').length, 9);
  assert.deepEqual(ids('classic'), ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8']);
  assert.deepEqual(ids('initial'), ['d1', 'd2', 'd3']);
  assert.deepEqual(ids('interim'), ['d1', 'd2', 'd3', 'd4', 'd5']);
  assert.equal(Object.keys(PRESETS).length, 4);
  assert.ok(isDefaultLayout(makeLayout('full')));
  assert.ok(!isDefaultLayout(makeLayout('classic')));
});

test('normalizeLayout cleans imported layouts', () => {
  const l = normalizeLayout({ preset: 'nope', name: '  x  ', fields: ['A', 'A', '', 'B'.repeat(99)], sections: [{ id: 'meta', include: false }, { id: 'd0', include: false, label: '' }, { id: 'evil', include: true }] });
  assert.equal(l.name, 'x');
  assert.deepEqual(l.fields, ['A', 'B'.repeat(40)]);
  assert.equal(l.sections.length, 10);
  assert.equal(l.sections[0].include, true); // report details cannot be dropped
  assert.equal(l.sections[1].include, false);
  assert.equal(l.sections[1].label, 'D0 Plan and emergency response');
  assert.equal(normalizeLayout(null).name, PRESETS.full.name);
});

test('progress counts only the disciplines in the layout', () => {
  const r = normalizeReport(EXAMPLE_8D);
  r.d8.closedDate = '';
  const p = layoutProgress(r, custom());
  assert.equal(p.total, 3); assert.equal(p.done, 3); assert.deepEqual(p.missing, []);
  assert.equal(layoutProgress(r, makeLayout('full')).done, 8);
});

test('custom header fields survive normalizeReport', () => {
  const r = normalizeReport({ ...EXAMPLE_8D, custom: { 'Supplier code': 'S-4471', 'Customer 8D number': 'C8D-22' } });
  assert.equal(r.custom['Supplier code'], 'S-4471');
  assert.deepEqual(normalizeReport({}).custom, {});
});

test('print rows follow the layout', () => {
  const r = normalizeReport({ ...EXAMPLE_8D, custom: { 'Supplier code': 'S-4471' } });
  const { rows } = toSheetRows(r, custom());
  const col = rows.map((x) => x[0]);
  assert.equal(col[0], 'Problem solving: first response');
  assert.ok(col.includes('Immediate containment'));
  assert.ok(!col.includes('D4 Root cause and escape point'));
  assert.ok(rows.some((x) => x[0] === 'Supplier code' && x[1] === 'S-4471'));
  assert.ok(rows.some((x) => x[0] === 'Completed disciplines' && x[1] === '3 of 3'));
  // Without a layout every discipline is there, as before.
  const all = toSheetRows(r).rows.map((x) => x[0]);
  for (const d of DISCIPLINES) assert.ok(all.includes(d.title));
});

test('Excel workbook follows the layout', async () => {
  setBrand(null);
  const r = normalizeReport({ ...EXAMPLE_8D, custom: { 'Customer 8D number': 'C8D-22' } });
  const { sheets } = await readXlsx(eightdWorkbook(r, custom()));
  const col = sheets[0].rows.map((x) => x[0]);
  assert.match(String(col.find((c) => String(c).startsWith('Problem solving'))), /first response 8D-2026-014/);
  assert.ok(col.includes('Immediate containment'));
  assert.ok(!col.includes('D5 Choose and verify permanent corrective actions'));
  assert.ok(sheets[0].rows.some((x) => x[0] === 'Customer 8D number' && x[1] === 'C8D-22'));
  assert.ok(sheets[0].rows.some((x) => x[0] === 'Customer layout' && x[1] === 'Customer A'));
  const std = await readXlsx(eightdWorkbook(r));
  const c2 = std.sheets[0].rows.map((x) => x[0]);
  for (const d of DISCIPLINES) assert.ok(c2.includes(d.title), d.title);
});
