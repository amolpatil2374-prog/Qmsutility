import test from 'node:test';
import assert from 'node:assert/strict';
import { fleissKappa, cohenKappa, exactCI, parseAttributeStudy, analyseAttribute, decisionVerdict, kappaBand } from '../src/lib/attribute.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

// Wikipedia, "Fleiss' kappa", worked example: 10 subjects, 14 raters, 5 categories. P̄ = 0.378, P̄e = 0.213, κ = 0.210.
// https://en.wikipedia.org/wiki/Fleiss%27_kappa
const FLEISS_COUNTS = [[0, 0, 0, 0, 14], [0, 2, 6, 4, 2], [0, 0, 3, 5, 6], [0, 3, 9, 2, 0], [2, 2, 8, 1, 1], [7, 7, 0, 0, 0], [3, 2, 6, 3, 0], [2, 5, 3, 2, 2], [6, 5, 2, 1, 0], [0, 2, 2, 3, 7]];
const subjects = FLEISS_COUNTS.map((row) => row.flatMap((c, j) => Array(c).fill(String(j + 1))));

test("Fleiss' kappa matches the Wikipedia worked example (0.210)", () => {
  near(fleissKappa(subjects), 0.210, 0.0005, 'kappa');
});

// Wikipedia, "Cohen's kappa", simple example: 50 proposals, both yes 20, A yes B no 5, A no B yes 10, both no 15. κ = 0.4.
// https://en.wikipedia.org/wiki/Cohen%27s_kappa
test("Cohen's kappa matches the Wikipedia example (0.4)", () => {
  const pairs = [...Array(20).fill(['Y', 'Y']), ...Array(5).fill(['Y', 'N']), ...Array(10).fill(['N', 'Y']), ...Array(15).fill(['N', 'N'])];
  near(cohenKappa(pairs), 0.4, 1e-12, 'kappa');
});

// Minitab "Example of Attribute Agreement Analysis": 37 of 50 matched, 95% CI (59.66, 85.37).
// https://support.minitab.com/minitab/help-and-how-to/quality-and-process-improvement/measurement-system-analysis/how-to/attribute-agreement-analysis/attribute-agreement-analysis/before-you-start/example
test('exact 95% interval matches Minitab (37 of 50: 59.66% to 85.37%)', () => {
  const [lo, hi] = exactCI(37, 50);
  near(lo * 100, 59.66, 0.01, 'lower'); near(hi * 100, 85.37, 0.01, 'upper');
  // Closed forms at the edges: x = n gives a lower bound of (α/2)^(1/n).
  near(exactCI(50, 50)[0], 0.025 ** (1 / 50), 1e-9, 'all matched'); assert.equal(exactCI(50, 50)[1], 1);
  assert.equal(exactCI(0, 10)[0], 0); near(exactCI(0, 10)[1], 1 - 0.025 ** (1 / 10), 1e-9, 'none matched');
});

// Hand-checked small study: 6 parts, standard, 2 appraisers × 2 trials, OK/NG.
const SMALL = `Part\tStandard\tAnil 1\tAnil 2\tBeth 1\tBeth 2
1\tOK\tOK\tOK\tOK\tOK
2\tOK\tOK\tOK\tOK\tNG
3\tNG\tNG\tNG\tNG\tNG
4\tNG\tOK\tNG\tNG\tNG
5\tOK\tOK\tOK\tOK\tOK
6\tNG\tNG\tNG\tOK\tOK`;

test('parses names from the header and checks row widths', () => {
  const s = parseAttributeStudy(SMALL, { appraisers: 2, trials: 2 });
  assert.ok(s.ok, s.errors.join());
  assert.deepEqual(s.appraisers, ['Anil', 'Beth']);
  assert.deepEqual(s.standard, ['OK', 'OK', 'NG', 'NG', 'OK', 'NG']);
  assert.deepEqual(s.data[1][1], ['OK', 'NG']);
  const bad = parseAttributeStudy('1\tOK\tOK', { appraisers: 2, trials: 2 });
  assert.equal(bad.ok, false);
});

test('agreement counts, kappas and decision rates for the small study', () => {
  const r = analyseAttribute(parseAttributeStudy(SMALL, { appraisers: 2, trials: 2 }), { good: 'ok' });
  // Within: Anil disagrees with himself on part 4, Beth on part 2.
  assert.deepEqual(r.within.map((w) => w.matched), [5, 5]);
  // Vs standard: Anil wrong on part 4; Beth wrong on parts 2 and 6.
  assert.deepEqual(r.vsStandard.map((w) => w.matched), [5, 4]);
  // Between: all four ratings equal on parts 1, 3, 5.
  assert.equal(r.between.matched, 3);
  assert.equal(r.allVsStandard.matched, 3);
  // Anil: 12 ratings vs standard, 11 agree. Cohen: po = 11/12; Anil OK 7/12, standard OK 6/12 → pe = 0.5.
  near(r.vsStandard[0].kappa, (11 / 12 - 0.5) / 0.5, 1e-12, 'Anil vs standard');
  // Decisions: bad parts 3 (×2 trials = 6 chances to miss). Anil misses once (part 4) → 1/6; no false alarms.
  near(r.decisions[0].missRate, 1 / 6, 1e-12, 'Anil miss'); assert.equal(r.decisions[0].falseAlarmRate, 0);
  // Beth: misses part 6 twice → 2/6; false alarm part 2 once → 1/6.
  near(r.decisions[1].missRate, 2 / 6, 1e-12, 'Beth miss'); near(r.decisions[1].falseAlarmRate, 1 / 6, 1e-12, 'Beth FA');
  assert.equal(r.decisions[0].verdict, 'unacceptable');
});

test('decision guidance and kappa bands', () => {
  assert.equal(decisionVerdict(0.95, 0.01, 0.03), 'acceptable');
  assert.equal(decisionVerdict(0.85, 0.04, 0.08), 'marginal');
  assert.equal(decisionVerdict(0.95, 0.06, 0.01), 'unacceptable');
  assert.equal(kappaBand(0.8), 'good'); assert.equal(kappaBand(0.5), 'fair'); assert.equal(kappaBand(0.2), 'poor');
});
