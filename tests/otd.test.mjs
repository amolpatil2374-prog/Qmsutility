import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDate, classify, summarize, inFullLevels } from '../src/lib/otd.js';

// Oracle PeopleSoft eSupplier "On-Time Metric": one shipment of 100 due on 15 Feb; received
// 10 on 11, 12 and 13 Feb and 70 on 15 Feb -> 75% early by count of receipts, 30% early by quantity.
test('matches the Oracle early-delivery example', () => {
  const due = parseDate('2026-02-15');
  const lines = [['2026-02-11', 10], ['2026-02-12', 10], ['2026-02-13', 10], ['2026-02-15', 70]]
    .map(([d, q]) => ({ supplier: 'S', due, received: parseDate(d), receivedQty: q }));
  const t = summarize(lines).total;
  assert.equal(t.earlyRate, 0.75);
  assert.equal(t.otd, 0.25);
  assert.equal(t.otdQty, 0.7); // so 30% of the quantity arrived early
});

// McKinsey, "Defining on-time, in-full in the consumer sector", exhibit 3: order of 100 cases
// on lines of 50, 30 and 20; 50, 30 and 10 delivered -> 90% (cases), 66% (lines), 0% (order).
test('matches the McKinsey in-full levels example', () => {
  const r = inFullLevels([{ ordered: 50, delivered: 50 }, { ordered: 30, delivered: 30 }, { ordered: 20, delivered: 10 }]);
  assert.equal(r.quantity, 0.9);
  assert.equal(r.line.toFixed(3), '0.667');
  assert.equal(r.order, 0);
});

test('delivery window tolerances', () => {
  const due = parseDate('2026-03-10');
  assert.equal(classify(due, parseDate('2026-03-08'), { earlyDays: 2 }).status, 'on time');
  assert.equal(classify(due, parseDate('2026-03-07'), { earlyDays: 2 }).status, 'early');
  assert.equal(classify(due, parseDate('2026-03-11')).status, 'late');
  assert.equal(classify(due, parseDate('2026-03-11'), { lateDays: 1 }).status, 'on time');
});

test('parses common date formats', () => {
  assert.equal(parseDate('2026-03-05'), Date.UTC(2026, 2, 5));
  assert.equal(parseDate('05/03/2026'), Date.UTC(2026, 2, 5));
  assert.equal(parseDate('5.3.26'), Date.UTC(2026, 2, 5));
  assert.equal(parseDate('46086'), Date.UTC(2026, 2, 5));
  assert.equal(parseDate('31/02/2026'), null);
  assert.equal(parseDate('soon'), null);
});

test('supplier summary with OTIF and PPM', () => {
  const d = (s) => parseDate(s);
  const lines = [
    { supplier: 'A', due: d('2026-01-10'), received: d('2026-01-10'), ordered: 100, receivedQty: 100, rejected: 1 },
    { supplier: 'A', due: d('2026-01-20'), received: d('2026-01-23'), ordered: 100, receivedQty: 100, rejected: 0 },
    { supplier: 'B', due: d('2026-01-15'), received: d('2026-01-15'), ordered: 50, receivedQty: 40, rejected: 0 },
  ];
  const r = summarize(lines);
  const A = r.suppliers.find((s) => s.name === 'A'), B = r.suppliers.find((s) => s.name === 'B');
  assert.equal(A.otd, 0.5);
  assert.equal(A.otif, 0.5);
  assert.equal(A.ppm, 5000);
  assert.equal(A.avgDaysLate, 3);
  assert.equal(B.otd, 1);
  assert.equal(B.otif, 0);
  assert.equal(r.total.lines, 3);
});
