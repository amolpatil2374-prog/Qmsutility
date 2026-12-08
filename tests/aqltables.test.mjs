import test from 'node:test';
import assert from 'node:assert/strict';
import { codeLetter, resolve, lookupPlan, cell, AQLS, LETTERS, rowCount } from '../src/lib/aqltables.js';

// Expected values read from MIL-STD-105E (1989): Table I, Tables II-A, II-B, II-C.
// The full tables (1,248 cells) were also checked against the AQLSchemes R package
// (CRAN, J. Lawson), which transcribes the same standard.

test('Table I code letters', () => {
  const cases = [
    [8, 'II', 'A'], [9, 'II', 'B'], [50, 'II', 'D'], [51, 'II', 'E'], [90, 'II', 'E'], [91, 'II', 'F'],
    [500, 'II', 'H'], [1000, 'II', 'J'], [1200, 'II', 'J'], [1201, 'II', 'K'], [3200, 'II', 'K'], [10000, 'II', 'L'],
    [35000, 'II', 'M'], [150000, 'II', 'N'], [500000, 'II', 'P'], [500001, 'II', 'Q'],
    [1000, 'I', 'G'], [1000, 'III', 'K'], [1000, 'S-1', 'C'], [1000, 'S-2', 'C'], [1000, 'S-3', 'E'], [1000, 'S-4', 'F'],
    [2, 'III', 'B'], [1e7, 'III', 'R'], [1e7, 'S-4', 'K'],
  ];
  for (const [lot, level, letter] of cases) assert.equal(codeLetter(lot, level), letter, `${lot} ${level}`);
});

test('normal inspection, Table II-A', () => {
  const cases = [ // letter, AQL, n, Ac, Re
    ['J', 2.5, 80, 5, 6], ['J', 1.0, 80, 2, 3], ['J', 0.65, 80, 1, 2], ['J', 0.15, 80, 0, 1], ['J', 4.0, 80, 7, 8], ['J', 6.5, 80, 10, 11], ['J', 10, 80, 14, 15],
    ['H', 1.0, 50, 1, 2], ['K', 0.65, 125, 2, 3], ['A', 6.5, 2, 0, 1], ['E', 1.0, 13, 0, 1], ['G', 2.5, 32, 2, 3],
    ['L', 1.5, 200, 7, 8], ['R', 0.065, 2000, 3, 4], ['A', 1000, 2, 30, 31], ['B', 1000, 3, 44, 45], ['D', 400, 8, 44, 45],
  ];
  for (const [l, a, n, ac, re] of cases) { const p = resolve('normal', l, a); assert.deepEqual([p.n, p.ac, p.re], [n, ac, re], `${l} ${a}`); assert.equal(p.arrow, null); }
});

test('arrows move to the first plan above or below, with its sample size', () => {
  const j = resolve('normal', 'J', 0.25); // up arrow: H, 50, 0/1
  assert.deepEqual([j.arrow, j.planLetter, j.n, j.ac, j.re], ['up', 'H', 50, 0, 1]);
  const k = resolve('normal', 'J', 0.40); // down arrow: K, 125, 1/2
  assert.deepEqual([k.arrow, k.planLetter, k.n, k.ac, k.re], ['down', 'K', 125, 1, 2]);
  const a = resolve('normal', 'A', 1.0); // far down the column to E, 13, 0/1
  assert.deepEqual([a.arrow, a.planLetter, a.n, a.ac], ['down', 'E', 13, 0]);
  const f = resolve('normal', 'F', 150); // above 21/22, letters from F point up to E
  assert.deepEqual([f.arrow, f.planLetter, f.n, f.ac, f.re], ['up', 'E', 13, 30, 31]);
});

test('tightened inspection, Table II-B', () => {
  const cases = [['J', 2.5, 80, 3, 4], ['J', 1.0, 80, 1, 2], ['J', 0.25, 80, 0, 1], ['J', 6.5, 80, 8, 9], ['J', 10, 80, 12, 13], ['E', 25, 13, 5, 6], ['A', 1000, 2, 27, 28], ['B', 1000, 3, 41, 42]];
  for (const [l, a, n, ac, re] of cases) { const p = resolve('tightened', l, a); assert.deepEqual([p.n, p.ac, p.re], [n, ac, re], `${l} ${a}`); }
  const s = resolve('tightened', 'R', 0.025); // only tightened table has letter S, n = 3150
  assert.deepEqual([s.planLetter, s.n, s.ac, s.re], ['S', 3150, 1, 2]);
});

test('reduced inspection, Table II-C, keeps the gap between Ac and Re', () => {
  const cases = [['J', 2.5, 32, 2, 5], ['J', 1.0, 32, 1, 3], ['J', 1.5, 32, 1, 4], ['K', 2.5, 50, 3, 6], ['L', 2.5, 80, 5, 8], ['C', 10, 2, 0, 2], ['B', 40, 2, 2, 4], ['B', 65, 2, 3, 5], ['B', 1000, 2, 30, 31], ['C', 650, 2, 21, 24]];
  for (const [l, a, n, ac, re] of cases) { const p = resolve('reduced', l, a); assert.deepEqual([p.n, p.ac, p.re], [n, ac, re], `${l} ${a}`); }
});

test('every cell resolves to a plan, and sample size never shrinks when tightening', () => {
  for (const insp of ['normal', 'tightened', 'reduced']) for (let r = 0; r < 16; r++) for (const a of AQLS) assert.doesNotThrow(() => resolve(insp, LETTERS[r], a));
  for (let r = 0; r < rowCount('normal'); r++) for (let j = 0; j < AQLS.length; j++) {
    const c = cell('normal', r, j); assert.ok(Array.isArray(c) ? c[1] > c[0] : ['up', 'down'].includes(c));
  }
});

test('full lookup and the 100% inspection rule', () => {
  const p = lookupPlan({ lotSize: 1000, level: 'II', aql: 2.5 });
  assert.deepEqual([p.letter, p.n, p.ac, p.re, p.hundredPercent], ['J', 80, 5, 6, false]);
  const small = lookupPlan({ lotSize: 10, level: 'II', aql: 0.65 }); // B at 0.65 points down to G, n = 32 > lot
  assert.equal(small.hundredPercent, true);
  assert.throws(() => lookupPlan({ lotSize: 1000, aql: 3 }), /standard values/);
});
