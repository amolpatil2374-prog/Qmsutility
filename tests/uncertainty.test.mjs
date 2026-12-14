import test from 'node:test';
import assert from 'node:assert/strict';
import { budget, typeA, tQuantile, roundSig, divisor, parseBudget, parseReadings, component } from '../src/lib/uncertainty.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

// EA-4/02 M:2022 Table E.1: coverage factor k for p = 95.45 % against effective degrees of freedom.
test('coverage factors match EA-4/02 Table E.1', () => {
  const table = { 1: 13.97, 2: 4.53, 3: 3.31, 4: 2.87, 5: 2.65, 6: 2.52, 7: 2.43, 8: 2.37, 9: 2.32, 10: 2.28, 15: 2.18, 20: 2.13, 30: 2.09, 50: 2.05 };
  for (const [v, k] of Object.entries(table)) near(tQuantile(0.9545, +v), k, 0.006, `ν=${v}`);
  near(tQuantile(0.9545, Infinity), 2.0, 0.001, 'ν=∞');
  near(tQuantile(0.95, Infinity), 1.95996, 1e-4, 'z 95%');
  near(tQuantile(0.95, 16), 2.12, 0.001, 't95(16)'); // GUM Table G.2
  near(tQuantile(0.99, 16), 2.92, 0.001, 't99(16)'); // GUM H.1.6
});

test('divisors (GUM 4.3.7, 4.3.9; EA-4/02 S6)', () => {
  near(divisor('rectangular'), Math.sqrt(3), 1e-12, 'rect');
  near(divisor('triangular'), Math.sqrt(6), 1e-12, 'tri');
  near(divisor('ushaped'), Math.sqrt(2), 1e-12, 'U');
  near(divisor('resolution'), 2 * Math.sqrt(3), 1e-12, 'res');
  near(divisor('normal', { k: 2 }), 2, 0, 'normal');
  near(component({ name: 'x', dist: 'typeA', value: 25, n: 3 }).u, 14.43, 0.005, 'typeA s/√n');
});

// EA-4/02 S3.8: five readings of a resistance ratio: mean 1.000 010 5, s = 0.158 × 10⁻⁶, u = 0.0707 × 10⁻⁶.
test('Type A from repeated readings (EA-4/02 S3)', () => {
  const r = typeA(parseReadings('1.0000104\n1.0000107 1.0000106; 1.0000103\t1.0000105'));
  assert.equal(r.n, 5); assert.equal(r.dof, 4);
  near(r.mean, 1.0000105, 1e-12, 'mean');
  near(r.s, 0.158e-6, 0.001e-6, 's');
  near(r.u, 0.0707e-6, 0.0001e-6, 'u');
  near(typeA([1, 2, 3, 4], { m: 1 }).u, typeA([1, 2, 3, 4]).s, 1e-15, 'single reading in result');
});

// EA-4/02 S2: calibration of a 10 kg weight. u(mX) = 29.2 mg with contributions rounded, U = 2 × u.
test('EA-4/02 S2 weight budget', () => {
  const b = budget([
    { name: 'mS', dist: 'normal', value: 45, k: 2 },
    { name: 'drift', dist: 'rectangular', value: 15 },
    { name: 'repeatability', dist: 'standard', value: 14.4 },
    { name: 'eccentricity', dist: 'rectangular', value: 10 },
    { name: 'buoyancy', dist: 'rectangular', value: 10 },
  ], { coverage: 'k2' });
  assert.ok(b.ok);
  near(b.rows[0].u, 22.5, 1e-9, 'm_S'); near(b.rows[1].u, 8.66, 0.005, 'drift'); near(b.rows[3].u, 5.77, 0.005, 'ecc');
  near(b.uc, 29.2, 0.05, 'u_c');
  assert.equal(b.k, 2); assert.equal(b.veff, Infinity);
  assert.equal(b.Utext, '58');
  near(b.p, 0.9545, 0.0001, 'coverage of k=2');
});

// GUM H.1 end gauge: contributions 25, 9.7, 2.9, 16.6 nm with ν 18, 25.6, 50, 2 → u_c = 32 nm, ν_eff = 16, U99 = 93 nm.
test('GUM H.1 Welch-Satterthwaite and t99', () => {
  const b = budget([
    { name: 'ls', dist: 'standard', value: 25, dof: 18 }, { name: 'd', dist: 'standard', value: 9.7, dof: 25.6 },
    { name: 'dα', dist: 'standard', value: 2.9, dof: 50 }, { name: 'dθ', dist: 'standard', value: 16.6, dof: 2 },
  ], { coverage: 'p99' });
  near(b.uc2, 1002, 1.5, 'u_c²'); assert.equal(Math.round(b.uc), 32);
  assert.equal(b.veff, 16);
  near(b.k, 2.92, 0.001, 't99(16)');
  assert.equal(b.Utext, '93');
  // H.1.6: ν(d) = 25.6 from u(d̄) = 5.8 (ν 24), u(d1) = 3.9 (ν 5), u(d2) = 6.7 (ν 8).
  const d = budget([{ dist: 'standard', value: 5.8, dof: 24 }, { dist: 'standard', value: 3.9, dof: 5 }, { dist: 'standard', value: 6.7, dof: 8 }]);
  near(d.uc, 9.7, 0.05, 'u(d)'); near(d.veffRaw, 25.6, 0.5, 'ν(d)');
});

// EA-4/02 S9: DMM at 100 V. Resolution ±0.05 V dominates: u_R/u1 = 0.22 ≤ 0.3, k = 1.65, U ≈ 0.05 V.
test('EA-4/02 S9 dominant rectangular contribution', () => {
  const rows = [{ name: 'VS', dist: 'normal', value: 0.002, k: 2, c: -1 }, { name: 'res', dist: 'rectangular', value: 0.05 }, { name: 'cal', dist: 'rectangular', value: 0.011, c: -1 }];
  const b = budget(rows, { coverage: 'p95' });
  near(b.uc, 0.030, 0.0005, 'u'); near(b.ratio, 0.22, 0.005, 'ratio');
  assert.equal(b.rule, 'dominant-rectangular');
  near(b.k, 1.65, 0.005, 'k'); near(b.U, 0.05, 0.002, 'U');
  const off = budget(rows, { coverage: 'p95', dominantRule: false });
  assert.equal(off.rule, null); near(off.k, 1.96, 0.001, 'k normal');
});

test('rounding to two significant digits (ILAC P14 §5.3)', () => {
  assert.deepEqual(roundSig(0.05849), { value: 0.058, decimals: 3 });
  assert.deepEqual(roundSig(0.05849, { mode: 'up' }), { value: 0.059, decimals: 3 });
  assert.deepEqual(roundSig(0.058, { mode: 'up' }), { value: 0.058, decimals: 3 });
  assert.equal(roundSig(123.4).value, 120);
  assert.equal(roundSig(9.96).value, 10);
});

test('errors and pasted budgets', () => {
  assert.equal(budget([]).ok, false);
  assert.equal(budget([{ name: 'a', dist: 'normal', value: 1 }]).ok, false); // k missing
  const p = parseBudget('Source\tDistribution\tValue\tk/n\tc\tdof\nCert\tnormal\t0.4\t2\t1\t\nRes\tresolution\t0.1\t\t\t\nRep\ttype A\t0.05\t10\t\t');
  assert.equal(p.rows.length, 3); assert.equal(p.rows[0].k, '2'); assert.equal(p.rows[2].n, '10');
  const b = budget(p.rows);
  assert.ok(b.ok); assert.equal(b.rows[2].dof, 9);
  assert.equal(parseBudget('X\tfoo\t1').errors.length, 1);
});
