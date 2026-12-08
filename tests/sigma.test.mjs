import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateSigma, sigmaFromDpo, dpmoFromSigma, normInv } from '../src/lib/sigma.js';

// iSixSigma, "Process Sigma Calculator Assumptions":
// 100 opportunities, 7 defects -> 93% yield, sigma 2.98 with the 1.5 shift (1.48 without).
// 1,000 opportunities, 3 defects -> 99.7% yield, sigma 4.25 with the shift (2.75 without).
// https://www.isixsigma.com/process-sigma-calculator/process-sigma-calculator-assumptions/
test('matches iSixSigma example: 7 defects in 100', () => {
  const r = calculateSigma({ units: 100, defectiveUnits: 7 });
  assert.equal(r.ok, true);
  assert.equal(Math.round(r.dpmo), 70000);
  assert.equal(Math.round(r.ppm), 70000);
  assert.equal(r.firstPassYield.toFixed(4), '0.9300');
  assert.equal(r.sigma.toFixed(2), '2.98');
  assert.equal(sigmaFromDpo(0.07, 0).toFixed(2), '1.48');
});

test('matches iSixSigma example: 3 defects in 1,000', () => {
  const r = calculateSigma({ units: 1000, defectiveUnits: 3 });
  assert.equal(r.sigma.toFixed(2), '4.25');
  assert.equal(sigmaFromDpo(0.003, 0).toFixed(2), '2.75');
});

// Wikipedia "Six Sigma", sigma level table with the 1.5 shift.
test('matches the standard sigma to DPMO table', () => {
  assert.equal(Math.round(dpmoFromSigma(3)), 66807);
  assert.equal(Math.round(dpmoFromSigma(4)), 6210);
  assert.equal(Math.round(dpmoFromSigma(5)), 233);
  assert.equal(dpmoFromSigma(6).toFixed(1), '3.4');
  assert.equal(sigmaFromDpo(3.4e-6).toFixed(2), '6.00');
  assert.equal(sigmaFromDpo(66807e-6).toFixed(2), '3.00');
});

test('normInv is accurate in the tails', () => {
  assert.ok(Math.abs(normInv(0.975) - 1.959963985) < 1e-6);
  assert.ok(Math.abs(normInv(1e-6) + 4.753424309) < 1e-5);
});

test('opportunities per unit', () => {
  const r = calculateSigma({ units: 500, defectiveUnits: 10, defects: 12, opportunities: 4 });
  assert.ok(Math.abs(r.dpu - 0.024) < 1e-12);
  assert.equal(Math.round(r.dpmo), 6000);
  assert.equal(Math.round(r.ppm), 20000);
});

test('rejects impossible inputs', () => {
  assert.equal(calculateSigma({ units: 10, defectiveUnits: 11 }).ok, false);
  assert.equal(calculateSigma({ units: 10, defectiveUnits: 3, defects: 2 }).ok, false);
  assert.equal(calculateSigma({ units: 0, defectiveUnits: 0 }).ok, false);
  assert.equal(calculateSigma({ units: 10, defectiveUnits: 1, opportunities: 0 }).ok, false);
});

test('zero defects gives no sigma and a warning', () => {
  const r = calculateSigma({ units: 50, defectiveUnits: 0 });
  assert.equal(r.sigma, null);
  assert.ok(r.warnings.length > 0);
});
