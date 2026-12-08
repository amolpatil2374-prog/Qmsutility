import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, toCsv, toTable, compareTables, findDuplicates, detectDelimiter } from '../src/lib/table.js';

// RFC 4180 section 2 rules 5-7: quoted fields with commas, line breaks and doubled quotes.
// https://www.rfc-editor.org/rfc/rfc4180#section-2
test('parses RFC 4180 quoted fields', () => {
  const { rows } = parseCsv('"aaa","b\r\nbb","ccc"\r\nzzz,yyy,xxx\r\n');
  assert.deepEqual(rows, [['aaa', 'b\r\nbb', 'ccc'], ['zzz', 'yyy', 'xxx']]);
  assert.deepEqual(parseCsv('"aaa","b""bb","ccc"').rows, [['aaa', 'b"bb', 'ccc']]);
  assert.deepEqual(parseCsv('a,,c\n').rows, [['a', '', 'c']]);
});

test('round-trips through toCsv', () => {
  const rows = [['id', 'note'], ['1', 'has, comma'], ['2', 'has "quote"'], ['3', 'two\nlines']];
  assert.deepEqual(parseCsv(toCsv(rows)).rows, rows);
});

test('detects semicolon and tab delimiters', () => {
  assert.equal(detectDelimiter('a;b;c\n1,5;2;3'), ';');
  assert.equal(detectDelimiter('a\tb\n1\t2'), '\t');
  assert.deepEqual(parseCsv('﻿a;b\n1,5;2').rows, [['a', 'b'], ['1,5', '2']]);
});

test('toTable skips blank rows, keeps file row numbers and makes headers unique', () => {
  const t = toTable([[], ['Part', 'Qty', 'Qty', ''], ['A', '1', '2', ''], ['', '', ''], ['B', '3']]);
  assert.deepEqual(t.headers, ['Part', 'Qty', 'Qty (2)', 'Column 4']);
  assert.deepEqual(t.rows.map((r) => r.n), [3, 5]);
  assert.deepEqual(t.rows[1].cells, ['B', '3', '', '']);
});

const A = toTable([['Part', 'Desc', 'Qty'], ['P1', 'Bolt', '10'], ['P2', 'Nut', '5'], ['P3', 'Washer', '7']]);
const B = toTable([['Part', 'Qty', 'Desc', 'Supplier'], ['P1', '10', 'bolt ', 'X'], ['P2', '6', 'Nut', 'Y'], ['P4', '1', 'Pin', 'Z']]);

test('compares by key column', () => {
  const r = compareTables(A, B, { keys: ['Part'], ignoreCase: true });
  assert.deepEqual(r.onlyA.map((x) => x.cells[0]), ['P3']);
  assert.deepEqual(r.onlyB.map((x) => x.cells[0]), ['P4']);
  assert.equal(r.same, 1);
  assert.equal(r.changed.length, 1);
  assert.deepEqual(r.changed[0].diffs, [{ column: 'Qty', a: '5', b: '6' }]);
  assert.deepEqual(r.onlyInBColumns, ['Supplier']);
});

test('case matters unless ignored', () => {
  const r = compareTables(A, B, { keys: ['Part'] });
  assert.equal(r.changed.length, 2);
});

test('compares whole rows without a key', () => {
  const r = compareTables(A, B, {});
  assert.equal(r.same, 0);
  assert.equal(r.onlyA.length, 3);
  const r2 = compareTables(A, B, { ignoreCase: true });
  assert.equal(r2.same, 1);
});

test('finds duplicates on chosen columns', () => {
  const T = toTable([['Lot', 'Part', 'Qty'], ['L1', 'P1', '5'], ['L2', 'P1', '5'], ['L1', 'P1', '5'], ['L3', 'P2', '1'], ['l1', 'p1', '5 ']]);
  const all = findDuplicates(T, {});
  assert.equal(all.groups.length, 1);
  assert.deepEqual(all.groups[0].map((r) => r.n), [2, 4]);
  const ci = findDuplicates(T, { ignoreCase: true });
  assert.deepEqual(ci.groups[0].map((r) => r.n), [2, 4, 6]);
  assert.equal(ci.duplicateRows, 2);
  assert.equal(ci.unique.length, 3);
  const byPart = findDuplicates(T, { keys: ['Part'] });
  assert.equal(byPart.duplicateRows, 2);
});

// Worked example shown on /excel-compare/.
test('page worked example: supplier part list revisions', () => {
  const A2 = toTable(parseCsv('Part,Description,Price\nP-100,Bracket,42.50\nP-101,Washer M8,1.20\nP-102,Bush,8.00\nP-103,Pin 6 mm,3.10\n').rows);
  const B2 = toTable(parseCsv('Part,Description,Price\nP-100,Bracket ,42.50\nP-101,Washer M8,1.35\nP-103,Pin 6 mm,3.10\nP-104,Clip,0.90\n').rows);
  const r = compareTables(A2, B2, { keys: ['Part'], trim: true });
  assert.deepEqual(r.onlyA.map((x) => x.cells[0]), ['P-102']);
  assert.deepEqual(r.onlyB.map((x) => x.cells[0]), ['P-104']);
  assert.deepEqual(r.changed.map((c) => [c.key[0], c.diffs]), [['P-101', [{ column: 'Price', a: '1.20', b: '1.35' }]]]);
  assert.equal(r.same, 2);
});
