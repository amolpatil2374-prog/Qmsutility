import test from 'node:test';
import assert from 'node:assert/strict';
import { constants, derivedConstants, xbarR, xbarRFromSummary, individuals, pChart, runRules, parseRows } from '../src/lib/spc.js';

// NIST/SEMATECH e-Handbook 6.3.2.1 table of A2, D3, D4 for n = 2..10.
// https://itl.nist.gov/div898/handbook/pmc/section3/pmc321.htm
const NIST = { 2: [1.880, 0, 3.267], 3: [1.023, 0, 2.575], 4: [0.729, 0, 2.282], 5: [0.577, 0, 2.115], 6: [0.483, 0, 2.004],
  7: [0.419, 0.076, 1.924], 8: [0.373, 0.136, 1.864], 9: [0.337, 0.184, 1.816], 10: [0.308, 0.223, 1.777] };
test('A2, D3 and D4 equal the NIST table and agree with d2 and d3', () => {
  for (const [n, [a2, d3, d4]] of Object.entries(NIST)) {
    const t = constants(+n);
    assert.deepEqual([t.A2, t.D3, t.D4], [a2, d3, d4]);
    const k = derivedConstants(+n);
    assert.ok(Math.abs(k.A2 - a2) <= 0.0015, `A2 n=${n}: ${k.A2}`);
    assert.ok(Math.abs(k.D3 - d3) <= 0.002, `D3 n=${n}: ${k.D3}`);
    assert.ok(Math.abs(k.D4 - d4) <= 0.002, `D4 n=${n}: ${k.D4}`);
  }
});

// Cylinder liner boring example, Purdue MEEM 4650 Quality Engineering lecture 18:
// grand mean 200.25, R-bar 7.60, n = 5 -> X-bar UCL 204.64, LCL 195.86; R UCL 16.07, LCL 0.
// https://engineering.purdue.edu/LSM/courses/MEEM4650_5650A/QualityEngr_Lecture18.pdf
test('matches the published cylinder liner X-bar and R limits', () => {
  const r = xbarRFromSummary({ grandMean: 200.25, rBar: 7.60, n: 5 });
  assert.equal(r.x.ucl.toFixed(2), '204.64');
  assert.equal(r.x.lcl.toFixed(2), '195.86');
  assert.equal(r.r.ucl.toFixed(2), '16.07');
  assert.equal(r.r.lcl, 0);
});

// NIST 6.3.3.2 p chart example: 30 wafers, 50 chips each. Inputs are from NIST;
// p-bar = 6.94 / 30 = 0.2313 and the limits are our calculation with the NIST formula.
const WAFERS = [0.24, 0.30, 0.16, 0.20, 0.08, 0.14, 0.32, 0.18, 0.28, 0.20, 0.10, 0.12, 0.34, 0.24, 0.44,
  0.16, 0.20, 0.10, 0.26, 0.22, 0.40, 0.36, 0.48, 0.30, 0.18, 0.24, 0.14, 0.26, 0.18, 0.12];
test('p chart on the NIST wafer example', () => {
  const r = pChart(WAFERS.map((f) => ({ defectives: Math.round(f * 50), size: 50 })));
  assert.equal(r.ok, true);
  assert.equal(r.pBar.toFixed(4), '0.2313');
  assert.equal(r.points[0].ucl.toFixed(4), '0.4102');
  assert.equal(r.points[0].lcl.toFixed(4), '0.0524');
  const out = r.points.map((p, i) => (p.p > p.ucl ? i + 1 : null)).filter(Boolean);
  assert.deepEqual(out, [15, 23]);
});

test('X-bar and R from raw subgroups', () => {
  const r = xbarR([[1, 3], [2, 4], [3, 5]]);
  assert.equal(r.ok, true);
  assert.equal(r.x.center, 3);
  assert.equal(r.r.center, 2);
  assert.ok(Math.abs(r.x.ucl - (3 + 1.880 * 2)) < 1e-12);
  assert.equal(xbarR([[1, 2], [1, 2, 3]]).ok, false);
  assert.equal(xbarR([[1], [2]]).ok, false);
});

test('individuals chart uses MR-bar / 1.128', () => {
  const r = individuals([10, 12, 11, 13]);
  assert.ok(Math.abs(r.r.center - 5 / 3) < 1e-12);
  assert.ok(Math.abs(r.x.ucl - (11.5 + 3 * (5 / 3) / 1.128)) < 1e-9);
});

test('run rules', () => {
  const flags = runRules([0, 0, 1, 2, 3, 4, 5, 6, 0, 9], 0.5, 8, -8);
  assert.ok(flags[9].includes('Beyond a control limit'));
  assert.ok(flags[7].includes('6 in a row rising or falling'));
  const side = runRules([1, 1, 1, 1, 1, 1, 1, 1], 0, 5, -5);
  assert.ok(side[7].includes('8 in a row on one side of the centre line'));
  assert.equal(side[6].length, 0);
});

test('parses pasted rows', () => {
  const r = parseRows('1\t2\t3\n\n4,5,6\nx 1 2\n');
  assert.deepEqual(r.rows, [[1, 2, 3], [4, 5, 6]]);
  assert.deepEqual(r.rejected, [4]);
});
