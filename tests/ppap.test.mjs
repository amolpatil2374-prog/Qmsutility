import test from 'node:test';
import assert from 'node:assert/strict';
import { ELEMENTS, parseDimensional, analyseDimensional, studyVerdict, readiness } from '../src/lib/ppap.js';
import { capability } from '../src/lib/capability.js';

test('18 PPAP elements, ending with the part submission warrant', () => {
  assert.equal(ELEMENTS.length, 18); assert.equal(ELEMENTS.at(-1), 'Part submission warrant');
});

test('dimensional rows: header skipped, limits and values read, OK / NOT OK per characteristic', () => {
  const t = 'No\tDescription\tNominal\tLSL\tUSL\tS1\tS2\tS3\n1\tLength\t50\t49.9\t50.1\t50.02\t49.98\t50.05\n2\tBore\t20\t19.99\t20.02\t20.01\t20.03\t20.00\n3\tFlatness\t\t\t0.05\t0.02\t0.03\t0.01';
  const p = parseDimensional(t);
  assert.ok(p.ok, p.errors.join());
  const a = analyseDimensional(p.rows);
  assert.deepEqual(a.map((r) => r.result), ['OK', 'NOT OK', 'OK']);
  assert.equal(a[1].outOfSpec, 1); assert.equal(a[2].lsl, null); assert.equal(a[1].max, 20.03);
});

test('Ppk for an initial study comes from the capability module once there are 25 values', () => {
  const vals = Array.from({ length: 30 }, (_, i) => 50 + ((i * 7) % 11 - 5) * 0.004);
  const [r] = analyseDimensional([{ charNo: '1', desc: 'L', nominal: 50, lsl: 49.9, usl: 50.1, values: vals }]);
  assert.equal(r.ppk, capability(vals, { lsl: 49.9, usl: 50.1 }).ppk);
  assert.equal(r.study, studyVerdict(r.ppk));
  const [few] = analyseDimensional([{ charNo: '1', desc: 'L', nominal: 50, lsl: 49.9, usl: 50.1, values: vals.slice(0, 5) }]);
  assert.equal(few.ppk, null);
});

test('initial study guidance: > 1.67 meets, 1.33–1.67 conditional, < 1.33 fails', () => {
  assert.equal(studyVerdict(1.8), 'meets'); assert.equal(studyVerdict(1.67), 'conditional'); assert.equal(studyVerdict(1.33), 'conditional'); assert.equal(studyVerdict(1.2), 'fails');
});

test('readiness counts required elements and blocks on NOT OK dimensions', () => {
  const el = ELEMENTS.map((name, i) => ({ name, required: i < 3, status: i < 2 ? 'Complete' : 'In progress' }));
  const r = readiness(el, [{ result: 'OK', study: null }]);
  assert.deepEqual([r.required, r.complete, r.open, r.ready], [3, 2, 1, false]);
  el[2].status = 'Complete';
  assert.equal(readiness(el, [{ result: 'OK', study: 'meets' }]).ready, true);
  assert.equal(readiness(el, [{ result: 'NOT OK', study: null }]).ready, false);
});

import { EXAMPLE_DIMS, exampleElements } from '../src/lib/ppap-example.js';
test('the illustrative example gives the results quoted on the page', () => {
  const dims = analyseDimensional(parseDimensional(EXAMPLE_DIMS).rows);
  assert.equal(dims[0].result, 'NOT OK'); assert.equal(dims[0].max, 152.53);
  assert.equal(dims[1].n, 30); assert.equal(dims[1].ppk.toFixed(2), '1.49'); assert.equal(dims[1].study, 'conditional');
  const r = readiness(exampleElements(), dims);
  assert.deepEqual([r.required, r.complete, r.dimsNg, r.ready], [14, 11, 1, false]);
});
