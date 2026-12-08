import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStudy, averageRange, anova, summarise, fPValue } from '../src/lib/grr.js';

// SAS/QC 14.1 User's Guide, Example "Gauge R&R for Gasket Thickness" (patterned after the
// ASQC Automotive Division / AIAG 1990 example): 3 operators × 10 parts × 2 trials.
// https://support.sas.com/documentation/cdl/en/qcug/68161/HTML/default/qcug_grr_sect011.htm
const T = {
  George: [[0.65, 0.60], [1.00, 1.00], [0.85, 0.80], [0.85, 0.95], [0.55, 0.45], [1.00, 1.00], [0.95, 0.95], [0.85, 0.80], [1.00, 1.00], [0.60, 0.70]],
  Jane: [[0.55, 0.55], [1.05, 0.95], [0.80, 0.75], [0.80, 0.75], [0.40, 0.40], [1.00, 1.05], [0.95, 0.90], [0.75, 0.70], [1.00, 0.95], [0.55, 0.50]],
  Robert: [[0.50, 0.55], [1.05, 1.00], [0.80, 0.80], [0.80, 0.80], [0.45, 0.50], [1.00, 1.05], [0.95, 0.95], [0.80, 0.80], [1.05, 1.05], [0.85, 0.80]],
};
const longText = Object.entries(T).flatMap(([op, parts]) => parts.flatMap((tr, p) => tr.map((v) => `${op}\t${p + 1}\t${v}`))).join('\n');
const wideText = Array.from({ length: 10 }, (_, p) => [p + 1, ...T.George[p], ...T.Jane[p], ...T.Robert[p]].join('\t')).join('\n');
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('parses long and wide layouts to the same study', () => {
  const a = parseStudy(longText), b = parseStudy(wideText, { operators: 3, trials: 2 });
  assert.ok(a.ok && b.ok);
  assert.deepEqual(a.operators, ['George', 'Jane', 'Robert']);
  assert.equal(a.trials, 2); assert.equal(a.parts.length, 10);
  assert.deepEqual(a.data, b.data);
});

test('Average and Range method matches SAS (5.15σ basis, as in the 1990 AIAG manual)', () => {
  const r = averageRange(parseStudy(longText));
  // SAS reports EV 0.17471, AV 0.15699, PV 0.90422 as 5.15σ spreads.
  near(5.15 * r.ev, 0.17471, 0.0003, 'EV');
  near(5.15 * r.av, 0.15699, 0.0003, 'AV');
  near(5.15 * r.pv, 0.90422, 0.0008, 'PV');
  assert.equal(r.outOfControl.length, 0); // SAS: no ranges outside the control limits
});

test('ANOVA variance components match SAS (5.15σ basis)', () => {
  const r = anova(parseStudy(longText));
  near(5.15 * r.ev, 0.18509, 0.00005, 'EV');
  near(5.15 * r.av, 0.15553, 0.00005, 'AV');
  near(5.15 * r.iv, 0.24340, 0.00005, 'IV');
  near(5.15 * r.pv, 0.99282, 0.00005, 'PV');
  assert.equal(r.table.length, 5);
  near(r.table.reduce((s, x) => s + (x.source === 'Total' ? 0 : x.ss), 0), r.table.at(-1).ss, 1e-12, 'SS add up');
});

test('summary percentages and ndc', () => {
  const r = anova(parseStudy(longText)), s = summarise(r, { k: 6 });
  near(s.pctGrr, r.grr / r.tv, 1e-12, '%GRR');
  assert.equal(s.ndc, Math.floor(1.41 * r.pv / r.grr));
  assert.ok(['acceptable', 'marginal', 'unacceptable'].includes(s.verdict));
  const t = summarise(r, { tolerance: 1, k: 6 }); near(t.pctTol, 6 * r.grr, 1e-12, '%tol');
});

test('F p-value', () => {
  near(fPValue(4.0, 2, 10), 1.8 ** -5, 1e-9, 'F(2,10)=4'); // closed form for d1 = 2: (1 + 2F/d2)^(-d2/2)
  near(fPValue(1, 5, 5), 0.5, 1e-9, 'median');
});

test('rejects unbalanced studies', () => {
  assert.equal(parseStudy('A\t1\t1.0\nA\t1\t1.1\nB\t1\t1.0').ok, false);
  assert.equal(parseStudy('1\t2\t3', { operators: 2, trials: 2 }).ok, false);
});
