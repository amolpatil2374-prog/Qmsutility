import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readXlsx, writeXlsx, crc32, colName, colIndex, serialToIso, safeSheetName } from '../src/lib/xlsx.js';

test('crc32 check value', () => {
  // Standard CRC-32 check value for "123456789" is 0xCBF43926.
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('column letters', () => {
  assert.equal(colName(0), 'A'); assert.equal(colName(25), 'Z'); assert.equal(colName(26), 'AA'); assert.equal(colName(701), 'ZZ'); assert.equal(colName(702), 'AAA');
  for (const i of [0, 25, 26, 51, 700, 16383]) assert.equal(colIndex(colName(i) + '1'), i);
});

test('Excel serial dates (1900 system)', () => {
  assert.equal(serialToIso(1), '1900-01-01');
  assert.equal(serialToIso(45000), '2023-03-15');
  assert.equal(serialToIso(45000.5), '2023-03-15 12:00:00');
  assert.equal(serialToIso(61), '1900-03-01');
  assert.equal(serialToIso(59), '1900-02-28');
});

test('reads a deflated workbook written by openpyxl', async () => {
  const { sheets } = await readXlsx(readFileSync(new URL('./fixtures/openpyxl-sample.xlsx', import.meta.url)));
  assert.deepEqual(sheets.map((s) => s.name), ['Parts', 'Second']);
  const r = sheets[0].rows;
  assert.deepEqual(r[0], ['Part No', 'Description', 'Qty', 'Received']);
  assert.deepEqual(r[1], ['P-100', 'Bracket, steel', '25', '2026-03-15']);
  assert.deepEqual(r[2], ['P-101', 'Washer "M8" & nut', '1.5', '2026-03-16']);
  assert.equal(r[3][0], 'P-102');
  assert.equal(r[4][1], 'Gap row 5');
  assert.deepEqual(sheets[1].rows[1], ['TRUE', 'x']);
});

test('write then read round trip', async () => {
  const bytes = writeXlsx([
    { name: 'Only in A', header: true, rows: [['Part', 'Qty'], ['P<1>', 3], ['Ünïcode & "q"', 2.5]] },
    { name: 'Bad/Name:*?', rows: [['x']] },
  ]);
  const { sheets } = await readXlsx(bytes);
  assert.deepEqual(sheets.map((s) => s.name), ['Only in A', 'Bad Name']);
  assert.deepEqual(sheets[0].rows, [['Part', 'Qty'], ['P<1>', '3'], ['Ünïcode & "q"', '2.5']]);
});

test('sheet names are unique and at most 31 characters', () => {
  const used = new Set();
  assert.equal(safeSheetName('A', used), 'A');
  assert.equal(safeSheetName('a', used), 'a (2)');
  assert.equal(safeSheetName('x'.repeat(40), used).length, 31);
});
