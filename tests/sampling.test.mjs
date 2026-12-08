import test from 'node:test';
import assert from 'node:assert/strict';
import { probAccept, aoq, aoql, checkPlan, designPlan, binomCdf } from '../src/lib/sampling.js';

// NIST/SEMATECH e-Handbook 6.2.3.2: OC curve of the (n = 52, c = 3) plan, and AOQ at p = 0.03
// with N = 10,000. https://itl.nist.gov/div898/handbook/pmc/section2/pmc232.htm
const NIST_OC = [[0.01, 0.998], [0.02, 0.980], [0.03, 0.930], [0.04, 0.845], [0.05, 0.739], [0.06, 0.620],
  [0.07, 0.502], [0.08, 0.394], [0.09, 0.300], [0.10, 0.223], [0.11, 0.162], [0.12, 0.115]];
test('OC curve matches NIST (52, 3) table', () => {
  // NIST rounds to 3 decimals; allow one unit in the last place.
  for (const [p, pa] of NIST_OC) assert.ok(Math.abs(probAccept(52, 3, p) - pa) <= 0.001, `p=${p}: ${probAccept(52, 3, p)}`);
});
test('AOQ and AOQL match NIST', () => {
  assert.ok(Math.abs(aoq(52, 3, 0.03, 10000) - 0.02775) < 0.0001); // NIST: 0.02775
  const m = aoql(52, 3, 10000);
  assert.ok(Math.abs(m.aoq - 0.0372) < 0.0005, `AOQL ${m.aoq}`); // NIST: 3.72% near p = 0.06
  assert.ok(Math.abs(m.p - 0.06) < 0.01);
});

test('binomial edge cases', () => {
  assert.equal(binomCdf(0, 10, 0), 1);
  assert.equal(binomCdf(3, 10, 1), 0);
  assert.ok(Math.abs(binomCdf(0, 1000, 0.001) - Math.pow(0.999, 1000)) < 1e-12);
});

test('designed plan is the smallest that meets both risks', () => {
  const d = designPlan({ aql: 0.01, ltpd: 0.06, alpha: 0.05, beta: 0.10 });
  assert.equal(d.ok, true);
  assert.ok(d.paAql >= 0.95 && d.paLtpd <= 0.10);
  // No smaller sample with any acceptance number satisfies both risks.
  for (let n = 1; n < d.n; n++) for (let c = 0; c < n; c++) {
    assert.ok(!(probAccept(n, c, 0.01) >= 0.95 && probAccept(n, c, 0.06) <= 0.10), `n=${n} c=${c} also works`);
  }
});

// Quoted in the AQL guide: AQL 1%, LTPD 6%, alpha 5%, beta 10% -> n = 110, Ac = 3.
test('design example used in the guide', () => {
  const d = designPlan({ aql: 0.01, ltpd: 0.06, alpha: 0.05, beta: 0.10 });
  assert.deepEqual([d.n, d.c], [110, 3]);
});

test('checkPlan reports risks and rejects bad input', () => {
  const r = checkPlan({ n: 52, c: 3, aql: 0.02, ltpd: 0.10, lotSize: 10000 });
  assert.equal(r.producerRisk.toFixed(3), '0.020');
  assert.equal(r.consumerRisk.toFixed(3), '0.223');
  assert.equal(checkPlan({ n: 5, c: 5, aql: 0.01 }).ok, false);
  assert.equal(checkPlan({ n: 50, c: 1, aql: 0.05, ltpd: 0.02 }).ok, false);
});
