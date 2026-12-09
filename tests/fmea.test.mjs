import test from 'node:test';
import assert from 'node:assert/strict';
import { actionPriority, rpn, analyse, parsePaste, riskFocus } from '../src/lib/fmea.js';

// Independent copy of the AIAG & VDA AP table, written from the Relyence help page
// (https://relyence.com/help/user-guide/fmea-ap.html) as range rules, not as a grid.
function relyence(s, o, d) {
  if (s >= 9) {
    if (o >= 6) return 'H';
    if (o >= 4) return d >= 2 ? 'H' : 'M';
    if (o >= 2) return d >= 7 ? 'H' : d >= 5 ? 'M' : 'L';
    return 'L';
  }
  if (s >= 7) {
    if (o >= 8) return 'H';
    if (o >= 6) return d >= 2 ? 'H' : 'M';
    if (o >= 4) return d >= 7 ? 'H' : 'M';
    if (o >= 2) return d >= 5 ? 'M' : 'L';
    return 'L';
  }
  if (s >= 4) {
    if (o >= 8) return d >= 5 ? 'H' : 'M';
    if (o >= 6) return d >= 2 ? 'M' : 'L';
    if (o >= 4) return d >= 7 ? 'M' : 'L';
    return 'L';
  }
  if (s >= 2) return o >= 8 && d >= 5 ? 'M' : 'L';
  return 'L';
}

test('AP table matches the independent copy in all 1,000 cells', () => {
  let n = 0;
  for (let s = 1; s <= 10; s++) for (let o = 1; o <= 10; o++) for (let d = 1; d <= 10; d++) {
    assert.equal(actionPriority(s, o, d), relyence(s, o, d), `S${s} O${o} D${d}`); n++;
  }
  assert.equal(n, 1000);
});

test('worked examples: Barsalou (2022) and the AIAG errata row', () => {
  // Barsalou, M. (2022) Management and Production Engineering Review 13(4), 59-71.
  assert.equal(rpn(8, 1, 5), 40); assert.equal(actionPriority(8, 1, 5), 'L');
  assert.equal(rpn(9, 3, 7), 189); assert.equal(actionPriority(9, 3, 7), 'H');
  // AIAG-VDA FMEA Handbook errata (June 2020): S 9, O 2-3, D 1 -> L.
  assert.equal(actionPriority(9, 2, 1), 'L'); assert.equal(actionPriority(9, 3, 1), 'L');
});

test('rejects ratings outside 1-10', () => {
  assert.equal(actionPriority(0, 5, 5), null); assert.equal(actionPriority(11, 5, 5), null);
  assert.equal(rpn('7', '3', ''), null); assert.equal(rpn('7', '3', '2'), 42); assert.equal(actionPriority(5.5, 5, 5), null);
});

test('analyse ranks by AP, then severity, then RPN, and flags hidden high-severity risks', () => {
  const r = analyse([
    { mode: 'a', s: 4, o: 8, d: 8 },   // RPN 256, AP H
    { mode: 'b', s: 10, o: 2, d: 7 },  // RPN 140, AP H
    { mode: 'c', s: 6, o: 5, d: 6 },   // RPN 180, AP L
    { mode: 'd', s: 7, o: 3, d: 5 },   // RPN 105, AP M
    { mode: 'e', s: 9, o: 1, d: 10 },  // RPN 90,  AP L
    { mode: 'f', s: '', o: 3, d: 3 },  // incomplete
  ], { rpnThreshold: 150 });
  assert.deepEqual(analyse(r.rows, { rankBy: 'ap' }).ranked.map((x) => x.mode), ['b', 'a', 'd', 'e', 'c', 'f']);
  // Default ranking is risk focus: b (S10, E14) act; a (S4, E64) plan; c (S6, E30) plan; d (S7, E15) plan; e (S9) plan.
  assert.equal(r.rankBy, 'focus');
  assert.deepEqual(r.ranked.map((x) => x.mode), ['b', 'e', 'd', 'c', 'a', 'f']);
  assert.equal(r.act, 1); assert.equal(r.plan, 4); assert.equal(r.watch, 0);
  assert.equal(r.H, 2); assert.equal(r.M, 1); assert.equal(r.L, 2); assert.equal(r.incomplete, 1);
  assert.equal(r.maxRpn, 256); assert.equal(r.overThreshold, 2); assert.equal(r.hiddenBySeverity, 1);
});

test('parses rows pasted from Excel, skipping a header', () => {
  const rows = parsePaste('Step\tMode\tEffect\tSeverity\tCause\tPrev\tO\tDet\tD\nDrill\tOversize\tLeak\t8\tWorn drill\tTool life\t4\tGauge\t5');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].mode, 'Oversize'); assert.equal(rows[0].s, '8'); assert.equal(rows[0].d, '5'); assert.equal(rows[0].action, '');
});

// Risk focus: QMS Tools' own method. Worked examples computed by hand from the published rules
// (E = O × D): Act now if S≥9 & E≥12, S≥7 & E≥48, S≥4 & E≥81; Plan if S≥9, S≥7 & E≥12, S≥4 & E≥30,
// S≥2 & E≥64, or S≥4 & O≥8; otherwise Watch.
test('risk focus: worked examples from the rules', () => {
  assert.equal(riskFocus(9, 3, 7), 'act');   // S9, E21 ≥ 12
  assert.equal(riskFocus(9, 2, 5), 'plan');  // S9, E10 < 12: safety still gets a plan
  assert.equal(riskFocus(10, 1, 1), 'plan');
  assert.equal(riskFocus(8, 6, 8), 'act');   // S8, E48
  assert.equal(riskFocus(8, 6, 7), 'plan');  // S8, E42
  assert.equal(riskFocus(8, 1, 5), 'watch'); // S8, E5
  assert.equal(riskFocus(5, 9, 9), 'act');   // S5, E81
  assert.equal(riskFocus(5, 5, 6), 'plan');  // S5, E30
  assert.equal(riskFocus(5, 5, 5), 'watch'); // S5, E25
  assert.equal(riskFocus(7, 9, 1), 'plan');  // frequent failure: O9, S7
  assert.equal(riskFocus(3, 8, 8), 'plan');  // S3, E64
  assert.equal(riskFocus(3, 10, 6), 'watch');// S3, E60, O≥8 needs S≥4
  assert.equal(riskFocus(1, 10, 10), 'watch');
  assert.equal(riskFocus(0, 5, 5), null); assert.equal(riskFocus(5, 5, ''), null);
});

test('risk focus never drops when any rating rises (all 1,000 cells)', () => {
  const rank = { watch: 1, plan: 2, act: 3 };
  for (let s = 1; s <= 10; s++) for (let o = 1; o <= 10; o++) for (let d = 1; d <= 10; d++) {
    const f = rank[riskFocus(s, o, d)];
    if (s < 10) assert.ok(rank[riskFocus(s + 1, o, d)] >= f, `S${s}→${s + 1} O${o} D${d}`);
    if (o < 10) assert.ok(rank[riskFocus(s, o + 1, d)] >= f, `S${s} O${o}→${o + 1} D${d}`);
    if (d < 10) assert.ok(rank[riskFocus(s, o, d + 1)] >= f, `S${s} O${o} D${d}→${d + 1}`);
  }
});

test('risk focus is never less cautious than Watch where AP says High, and every S 9-10 line gets at least a plan', () => {
  for (let s = 1; s <= 10; s++) for (let o = 1; o <= 10; o++) for (let d = 1; d <= 10; d++) {
    if (actionPriority(s, o, d) === 'H') assert.notEqual(riskFocus(s, o, d), 'watch', `S${s} O${o} D${d}`);
    if (s >= 9) assert.notEqual(riskFocus(s, o, d), 'watch');
  }
});
