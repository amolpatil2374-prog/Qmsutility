import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDate, addMonths, dueDate, parseInterval, register, importRows, toICS, createStore } from '../src/lib/calibration.js';

test('month arithmetic matches the Microsoft EDATE examples', () => {
  // https://support.microsoft.com/en-us/excel/edate-function: 15-Jan-11 +1 -> 15-Feb-11, -1 -> 15-Dec-10, +2 -> 15-Mar-11
  assert.equal(addMonths('2011-01-15', 1), '2011-02-15');
  assert.equal(addMonths('2011-01-15', -1), '2010-12-15');
  assert.equal(addMonths('2011-01-15', 2), '2011-03-15');
  // Apple Numbers EDATE example: 15 Jan 2000 - 24 months -> 15 Jan 1998
  assert.equal(addMonths('2000-01-15', -24), '1998-01-15');
});

test('end of month and leap years', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2028-01-31', 1), '2028-02-29');
  assert.equal(addMonths('2026-08-31', 6), '2027-02-28');
  assert.equal(dueDate('2024-02-29', parseInterval('1 year')), '2025-02-28');
  assert.equal(dueDate('2026-03-01', parseInterval('90 days')), '2026-05-30');
  assert.equal(dueDate('2026-03-01', parseInterval('2w')), '2026-03-15');
});

test('parses common date and interval formats', () => {
  assert.equal(parseDate('2026-03-05'), '2026-03-05');
  assert.equal(parseDate('05/03/2026'), '2026-03-05'); // day first
  assert.equal(parseDate('15-Jan-2026'), '2026-01-15');
  assert.equal(parseDate('15 Jan 26'), '2026-01-15');
  assert.equal(parseDate(46023), '2026-01-01'); // Excel serial
  assert.equal(parseDate('31/02/2026'), null);
  assert.deepEqual(parseInterval('12'), { n: 12, unit: 'months' });
  assert.deepEqual(parseInterval('6 M'), { n: 6, unit: 'months' });
  assert.deepEqual(parseInterval(365, 'days'), { n: 365, unit: 'days' });
  assert.equal(parseInterval('0'), null); assert.equal(parseInterval('soon'), null);
});

test('register sorts by urgency and counts statuses', () => {
  const items = [
    { id: 'G-3', last: '2026-01-10', interval: { n: 12, unit: 'months' } }, // due 2027-01-10, ok
    { id: 'G-1', last: '2025-11-01', interval: { n: 1, unit: 'months' } },  // due 2025-12-01, overdue
    { id: 'G-2', last: '2025-12-01', interval: { n: 3, unit: 'months' } },  // due 2026-03-01, within 30 days of 2026-02-10
    { id: 'G-4', last: '', interval: { n: 6, unit: 'months' } },            // incomplete
    { id: 'G-5', last: '2020-01-01', interval: { n: 6, unit: 'months' }, inactive: true },
  ];
  const r = register(items, '2026-02-10', 30);
  assert.deepEqual(r.rows.map((x) => x.id), ['G-1', 'G-2', 'G-4', 'G-3', 'G-5']);
  assert.deepEqual([r.overdue, r.due, r.incomplete, r.ok, r.inactive, r.active], [1, 1, 1, 1, 1, 4]);
  assert.equal(r.rows[0].days, -71);
  assert.equal(r.onTime, 0.5);
});

test('imports a sheet by its headers and derives missing intervals from due dates', () => {
  const { items, mapped } = importRows([
    ['Sr No', 'Instrument', 'Location', 'Cal. Date', 'Frequency', 'Due Date', 'Status'],
    ['VC-01', 'Vernier caliper 0-150', 'QA lab', '05/01/2026', '12 months', '', 'In use'],
    ['MM-02', 'Micrometer 0-25', 'Line 2', '2026-01-10', '', '2026-07-09', ''],
    ['PG-09', 'Pressure gauge', 'Store', '2019-04-01', '12', '', 'Scrapped'],
    ['', '', '', '', '', '', ''],
  ]);
  assert.equal(mapped.id, 0); assert.equal(mapped.last, 3); assert.equal(mapped.due, 5);
  assert.equal(items.length, 3);
  assert.deepEqual(items[0].interval, { n: 12, unit: 'months' }); assert.equal(items[0].last, '2026-01-05');
  assert.deepEqual(items[1].interval, { n: 180, unit: 'days' });
  assert.equal(items[2].inactive, true); assert.equal(items[0].inactive, false);
});

test('calendar file and storage', () => {
  const r = register([{ id: 'VC-01', name: 'Caliper; 150', last: '2026-01-05', interval: { n: 12, unit: 'months' } }], '2026-02-01');
  const ics = toICS(r.rows, '2026-02-01T10:00:00.000Z');
  assert.match(ics, /DTSTART;VALUE=DATE:20270105\r\n/);
  assert.ok(ics.includes('SUMMARY:Calibration due: VC-01 Caliper' + String.fromCharCode(92) + '; 150'));
  const mem = new Map(), st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const a = createStore(st); assert.ok(a.set([{ id: 'X', last: '2026-01-01', interval: '6' }]));
  assert.deepEqual(createStore(st).items()[0].interval, { n: 6, unit: 'months' });
});
