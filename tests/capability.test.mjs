import test from 'node:test';
import assert from 'node:assert/strict';
import { indices, describe, capability, parseValues } from '../src/lib/capability.js';

// NIST/SEMATECH e-Handbook 6.1.6 example: USL 20, LSL 8, mean 16, s 2.
test('matches NIST worked example', () => {
  const r = indices({ mean: 16, sigma: 2, usl: 20, lsl: 8 });
  assert.equal(r.spread.toFixed(4), '1.0000');
  assert.equal(r.upper.toFixed(4), '0.6667');
  assert.equal(r.lower.toFixed(4), '1.3333');
  assert.equal(r.k.toFixed(4), '0.6667');
});

test('one-sided spec uses only that side', () => {
  const r = indices({ mean: 16, sigma: 2, usl: 20, lsl: null });
  assert.equal(r.spread, null);
  assert.equal(r.k.toFixed(4), '0.6667');
});

test('describe: hand-checked small data set', () => {
  // values 10, 12, 11, 13: mean 11.5; deviations^2 sum = 2.25+0.25+0.25+2.25 = 5; s = sqrt(5/3)
  // moving ranges 2,1,2 -> average 5/3; within sigma = (5/3)/1.128
  const d = describe([10, 12, 11, 13]);
  assert.equal(d.mean, 11.5);
  assert.ok(Math.abs(d.overallSigma - Math.sqrt(5 / 3)) < 1e-12);
  assert.ok(Math.abs(d.avgMovingRange - 5 / 3) < 1e-12);
  assert.ok(Math.abs(d.withinSigma - (5 / 3) / 1.128) < 1e-12);
});

test('parseValues accepts Excel column paste and reports junk', () => {
  const { values, rejected } = parseValues('10.1\r\n10,2\n\t9.8; abc 10');
  assert.deepEqual(values, [10.1, 10, 2, 9.8, 10]);
  assert.deepEqual(rejected, ['abc']);
});

test('capability validates inputs', () => {
  assert.equal(capability([1, 2, 3], { usl: null, lsl: null }).ok, false);
  assert.equal(capability([1, 2, 3], { usl: 1, lsl: 2 }).ok, false);
  assert.equal(capability([5, 5, 5], { usl: 6, lsl: 4 }).ok, false);
  const r = capability([10, 12, 11, 13], { usl: 16, lsl: 7 });
  assert.equal(r.ok, true);
  assert.equal(r.warnings.length, 1);
});

// ---------- Subgroups, expected PPM, normality, verdict ----------
import { readFileSync } from 'node:fs';
import { expectedPpm, andersonDarling, verdict } from '../src/lib/capability.js';
import { parseRows } from '../src/lib/spc.js';

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b} (tol ${tol})`);

test('expected PPM matches the normal table: 3 sigma one side = 1,349.9 PPM', () => {
  // Standard normal upper tail at z = 3 is 0.0013499 (NIST/SEMATECH e-Handbook 1.3.6.7.1 normal table).
  const r = expectedPpm({ mean: 0, sigma: 1, usl: 3, lsl: null });
  near(r.total, 1349.9, 0.5);
  const two = expectedPpm({ mean: 0, sigma: 1, usl: 3, lsl: -3 });
  near(two.total, 2699.8, 1);
  near(two.above, two.below, 1e-9);
});

test('subgroup capability: within sigma = R-bar / d2 (25 x 5 data set, cross-checked with SciPy 1.18)', () => {
  const { rows } = parseRows(readFileSync(new URL('./fixtures/cpk-subgroups.txt', import.meta.url), 'utf8'));
  const r = capability([], { usl: 10.06, lsl: 9.94, subgroups: rows });
  assert.equal(r.ok, true);
  assert.equal(r.stats.n, 125);
  near(r.stats.withinSigma, 0.0120378, 1e-6);
  near(r.stats.overallSigma, 0.0119737, 1e-6);
  near(r.cp, 1.6614, 1e-4); near(r.cpk, 1.6324, 1e-4); near(r.pp, 1.6703, 1e-4); near(r.ppk, 1.6412, 1e-4);
  near(r.ppmWithin.total, 0.6835, 0.01); near(r.ppmOverall.total, 0.5963, 0.01);
  near(r.normality.a2, 0.23410, 1e-3);
  assert.equal(r.normality.normal, true);
  assert.equal(r.observedPpm, 0);
});

test('subgroup validation', () => {
  assert.equal(capability([], { usl: 1, lsl: 0, subgroups: [[1, 2], [1, 2, 3]] }).ok, false);
  assert.equal(capability([], { usl: 1, lsl: 0, subgroups: [[1, 2, 3]] }).ok, false);
  assert.equal(capability([], { usl: 20, lsl: 0, subgroups: [[1], [2]] }).ok, false);
});

test('Anderson-Darling flags clearly skewed data', () => {
  // Exponential-like values: 1..40 squared. SciPy 1.18 stats.anderson gives A2 = 1.28298.
  const v = Array.from({ length: 40 }, (_, i) => (i + 1) ** 2);
  const r = andersonDarling(v);
  near(r.a2, 1.28298, 1e-4);
  assert.equal(r.normal, false);
  assert.equal(andersonDarling([1, 2, 3]), null);
});

test('verdict against a customer minimum', () => {
  assert.equal(verdict(1.40, 1.33).pass, true);
  assert.equal(verdict(1.40, 1.67).pass, false);
  assert.equal(verdict(null, 1.33), null);
});

test('page worked example: mean 16, sigma 2, limits 8 and 20 (NIST 6.1.6 + normal table 1.3.6.7.1)', () => {
  // Area 0 to Z = 2.00 is 0.47725, so P(Z > 2) = 0.02275 -> 22,750 PPM above the USL.
  const r = expectedPpm({ mean: 16, sigma: 2, usl: 20, lsl: 8 });
  near(r.above, 22750, 1);
  near(r.below, 31.7, 0.1);
});
