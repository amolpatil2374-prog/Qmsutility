import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPlan, fromFmea, COLUMNS, emptyRow } from '../src/lib/controlplan.js';
import { riskFocus, FOCUS_LABEL } from '../src/lib/fmea.js';

const full = { opNo: '20', process: 'Finish turning', machine: 'CNC lathe L-04', charNo: '3', product: 'Bearing seat diameter', processChar: '', special: 'SC', spec: 'Ø25.000 ± 0.010', technique: 'Air gauge', size: '5', freq: 'Every 2 h', method: 'X̄-R chart', reaction: 'Stop, quarantine since last good check, adjust offset, inform QA' };

test('covers the IATF 16949 Annex A columns', () => {
  const headers = COLUMNS.map((c) => c[1]).join('|');
  for (const w of ['Process', 'Machine', 'Product characteristic', 'Process characteristic', 'Special', 'Specification', 'measurement technique', 'Sample size', 'Sample frequency', 'Control method', 'Reaction plan']) assert.match(headers, new RegExp(w));
});

test('a complete special-characteristic line passes; blank lines are ignored', () => {
  const r = checkPlan([full, emptyRow()]);
  assert.deepEqual(r.counts, { lines: 1, errors: 0, warnings: 0, special: 1 });
});

test('a special characteristic missing its controls gives errors, a normal one warnings', () => {
  const sc = checkPlan([{ ...full, technique: '', reaction: '', spec: '' }]);
  assert.equal(sc.counts.errors, 3);
  const normal = checkPlan([{ ...full, special: '', technique: '', reaction: '' }]);
  assert.equal(normal.counts.errors, 0); assert.equal(normal.counts.warnings, 2);
  assert.equal(checkPlan([{ ...full, product: '', processChar: '' }]).issues[0].field, 'product');
});

test('error-proofing needs no sample size or frequency', () => {
  const r = checkPlan([{ ...full, special: '', size: '', freq: '', method: 'Error-proofing: part present sensor, verified each shift' }]);
  assert.equal(r.counts.warnings, 0);
});

test('FMEA lines import with severity and AP, and severity 9-10 is flagged for review', () => {
  const rows = fromFmea([{ step: 'Press bearing', mode: 'Bearing not fully seated', effect: 'Noise, early failure', s: '9', cause: 'Press force low', prevention: 'Force monitor', o: '4', detection: 'Height gauge 100%', d: '3' }], { apOf: (s, o, d) => FOCUS_LABEL[riskFocus(s, o, d)] });
  assert.equal(rows[0].process, 'Press bearing'); assert.equal(rows[0].processChar, 'Press force low');
  assert.equal(rows[0].method, 'Force monitor; Height gauge 100%');
  assert.match(rows[0].note, /^From FMEA: S9 O4 D3, risk focus Act now$/);
  const r = checkPlan(rows);
  assert.ok(r.issues.some((x) => x.field === 'special' && /severity 9/.test(x.text)));
});
