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
