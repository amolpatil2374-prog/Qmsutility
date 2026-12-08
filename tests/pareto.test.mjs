import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInput, pareto } from '../src/lib/pareto.js';

// Oregon State University Extension, EM 8771 (2002), Figure 2: 473 nonconformities.
const OSU = [['Size out of specification', 194], ['Fuzzy grain', 105], ['Machine tear-out', 61], ['Burn marks', 44], ['Stain/rot', 31],
  ['Loose knots', 18], ['Splits', 11], ['Raised grain', 4], ['Dents', 3], ['Oil/grease marks', 2]];

test('OSU EM 8771 worked example: shares, cumulative shares and vital few', () => {
  const shuffled = [...OSU].reverse().map(([name, value]) => ({ name, value }));
  const r = pareto(shuffled);
  assert.equal(r.total, 473);
  assert.deepEqual(r.rows.map((x) => x.name), OSU.map((x) => x[0]));
  const pct = r.rows.map((x) => Math.round(x.share * 100));
  assert.deepEqual(pct.slice(0, 7), [41, 22, 13, 9, 7, 4, 2]);
  const cum = r.rows.map((x) => Math.round(x.cumShare * 100));
  assert.deepEqual(cum.slice(0, 7), [41, 63, 76, 85, 92, 96, 98]);
  assert.equal(r.vitalCount, 4); // 76% after three, 85% after four
  assert.ok(Math.abs(r.vitalShare - 404 / 473) < 1e-12);
});

test('parse counts with a header row, and a plain defect log', () => {
  const a = parseInput('Defect\tQty\nBurr\t12\nScratch\t5\nBurr\t3\n');
  assert.equal(a.mode, 'counts');
  assert.deepEqual(a.items, [{ name: 'Burr', value: 15 }, { name: 'Scratch', value: 5 }]);
  const b = parseInput('Burr\nScratch\nBurr\nDent');
  assert.equal(b.mode, 'list');
  assert.deepEqual(b.items, [{ name: 'Burr', value: 2 }, { name: 'Scratch', value: 1 }, { name: 'Dent', value: 1 }]);
  const c = parseInput('Size, out of spec, 1,200\nDent, 30');
  assert.deepEqual(c.items, [{ name: 'Size, out of spec', value: 1200 }, { name: 'Dent', value: 30 }]);
});

test('small categories fold into Other, which goes last', () => {
  const r = pareto(OSU.map(([name, value]) => ({ name, value })), { otherBelow: 0.03 });
  const last = r.rows[r.rows.length - 1];
  assert.equal(last.name, 'Other'); assert.equal(last.value, 4 + 3 + 2 + 11); assert.equal(last.members, 4);
  assert.equal(r.total, 473);
});

test('errors', () => {
  assert.equal(pareto([]).ok, false);
  assert.equal(pareto([{ name: 'a', value: 1 }], { cutoff: 0 }).ok, false);
});
