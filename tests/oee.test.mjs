import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateOee } from '../src/lib/oee.js';

// Worked example: https://evocon.com/kb/how-to-calculate-oee-formulas-examples
// 252 h planned, 162.75 h run, 8,300 total, 8,000 good, 9,765 max pieces in run time (=> 60 s ideal cycle).
test('matches Evocon worked example', () => {
  const r = calculateOee({ plannedMinutes: 252 * 60, downtimeMinutes: (252 - 162.75) * 60, idealCycleSeconds: 60, totalCount: 8300, goodCount: 8000 });
  assert.equal(r.ok, true);
  assert.equal(r.availability.toFixed(3), '0.646');
  assert.equal(r.performance.toFixed(2), '0.85');
  assert.equal(r.quality.toFixed(3), '0.964');
  assert.equal(r.oee.toFixed(3), '0.529');
});

test('losses add up to planned time', () => {
  const r = calculateOee({ plannedMinutes: 480, downtimeMinutes: 47, idealCycleSeconds: 1, totalCount: 19271, goodCount: 18848 });
  const l = r.losses;
  const sum = l.availabilityMinutes + l.performanceMinutes + l.qualityMinutes + l.fullyProductiveMinutes;
  assert.ok(Math.abs(sum - 480) < 1e-9);
  assert.ok(Math.abs(r.oee - l.fullyProductiveMinutes / 480) < 1e-12);
});

test('rejects impossible inputs', () => {
  assert.equal(calculateOee({ plannedMinutes: 100, downtimeMinutes: 120, idealCycleSeconds: 1, totalCount: 10, goodCount: 5 }).ok, false);
  assert.equal(calculateOee({ plannedMinutes: 100, downtimeMinutes: 10, idealCycleSeconds: 1, totalCount: 10, goodCount: 11 }).ok, false);
  assert.equal(calculateOee({ plannedMinutes: 100, downtimeMinutes: 100, idealCycleSeconds: 1, totalCount: 10, goodCount: 5 }).ok, false);
  assert.equal(calculateOee({ plannedMinutes: NaN, downtimeMinutes: 1, idealCycleSeconds: 1, totalCount: 10, goodCount: 5 }).ok, false);
});

test('warns when performance exceeds 100%', () => {
  const r = calculateOee({ plannedMinutes: 60, downtimeMinutes: 0, idealCycleSeconds: 120, totalCount: 60, goodCount: 60 });
  assert.equal(r.warnings.length, 1);
});

test('performance above 100% never shows a negative loss', () => {
  // 60 min run, ideal 120 s x 60 pcs = 120 min of ideal output: 60 min "gained", 0 min lost.
  const r = calculateOee({ plannedMinutes: 60, downtimeMinutes: 0, idealCycleSeconds: 120, totalCount: 60, goodCount: 60 });
  assert.equal(r.losses.performanceMinutes, 0);
  assert.equal(r.losses.speedGainMinutes, 60);
  for (const [k, m] of Object.entries(r.losses)) assert.ok(m >= 0, `${k} is not negative`);
  // Normal case: no gain reported.
  const n = calculateOee({ plannedMinutes: 100, downtimeMinutes: 10, idealCycleSeconds: 60, totalCount: 80, goodCount: 78 });
  assert.equal(n.losses.speedGainMinutes, 0);
  assert.ok(Math.abs(n.losses.performanceMinutes - 10) < 1e-9);
});
