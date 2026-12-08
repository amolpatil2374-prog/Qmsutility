import test from 'node:test';
import assert from 'node:assert/strict';
import { monthKey, parseReceipts, laneyP, analyse, ppm } from '../src/lib/supplierppm.js';
import { pChart } from '../src/lib/spc.js';
import { exampleReceipts, EXAMPLE_TARGET } from '../src/lib/supplierppm-example.js';

const close = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('reads months in the common spreadsheet forms', () => {
  for (const s of ['2026-03', '2026-03-14', '14/03/2026', '14.03.2026', '03/2026', 'Mar-26', 'Mar 2026', 'March 2026', "Mar'26", '46095']) assert.equal(monthKey(s), '2026-03', s);
  assert.equal(monthKey('2026-13'), null);
  assert.equal(monthKey('soon'), null);
});

test('parses receipts, skips a header and reports bad rows', () => {
  const p = parseReceipts('Supplier\tMonth\tReceived\tRejected\nA\t2026-01\t1,000\t2\tBurr\tP1\nB\tJan-26\t500\t');
  assert.ok(p.ok);
  assert.deepEqual(p.rows[0], { supplier: 'A', month: '2026-01', received: 1000, rejected: 2, defect: 'Burr', part: 'P1' });
  assert.equal(p.rows[1].rejected, 0);
  const bad = parseReceipts('A\t2026-01\t10\t20\nB\tsoon\t10\t0');
  assert.equal(bad.ok, false);
  assert.match(bad.errors[0], /more than received/);
  assert.match(bad.errors[1], /not a month/);
});

test('PPM is rejected / received x 1,000,000', () => {
  assert.equal(ppm(3, 20000), 150);
  assert.equal(ppm(0, 0), null);
});

// SPC for Excel, "Laney p' Control Chart": 16 months of members managed by phone.
const LANEY = [[8755, 3852], [9800, 4100], [17000, 7083], [16400, 7339], [19500, 9406], [19800, 9310], [21200, 7250], [22300, 10400],
  [21600, 9250], [20500, 9950], [18700, 9846], [18900, 9854], [14300, 8034], [14800, 8162], [14500, 8122], [14600, 8200]];
test("Laney p' chart matches the SPC for Excel worked example", () => {
  const l = laneyP(LANEY.map(([size, defectives]) => ({ size, defectives })));
  close(l.pBar, 0.4774, 0.00005);
  close(l.mrBar, 10.4108, 0.0005);
  close(l.points[0].z, -7.005, 0.0005);
  close(l.points[0].ucl, 0.6252, 0.00005); close(l.points[0].lcl, 0.3296, 0.00005);
  close(l.points[6].ucl, 0.5724, 0.00005); close(l.points[6].lcl, 0.3824, 0.00005);
  close(l.points[15].ucl, 0.5918, 0.00005); close(l.points[15].lcl, 0.3629, 0.00005);
  assert.equal(l.points[6].below, true); // July 2007 (34.20%) is below its LCL
});

test("Laney p' equals the p chart when the z spread is binomial (σz = 1)", () => {
  // Build p values exactly 1 sigma above and below p-bar, alternating: MR(z) = 2, but scale so σz = 1.
  const n = 10000, pBar = 0.01, s = Math.sqrt((pBar * (1 - pBar)) / n) * 0.564; // MR = 2·0.564 = 1.128 → σz = 1
  const samples = [1, -1, 1, -1].map((k) => ({ size: n, defectives: (pBar + k * s) * n }));
  const l = laneyP(samples), p = pChart(samples.map((x) => ({ ...x, defectives: Math.round(x.defectives) })));
  close(l.sigmaZ, 1, 1e-9);
  close(l.points[0].ucl, p.points[0].ucl, 1e-4);
});

test('needs 3 months for the chart and copes with zero rejects', () => {
  assert.equal(laneyP([{ size: 10, defectives: 0 }, { size: 10, defectives: 1 }]).ok, false);
  const z = laneyP([{ size: 10, defectives: 0 }, { size: 10, defectives: 0 }, { size: 10, defectives: 0 }]);
  assert.ok(z.ok); assert.equal(z.points.some((p) => p.above), false);
});

test('status: above target, watch on a latest-month spike, ok', () => {
  const rows = (sup, rejects) => rejects.map((r, i) => ({ supplier: sup, month: `2026-0${i + 1}`, received: 10000, rejected: r, defect: 'X', part: '' }));
  const a = analyse([...rows('High', [8, 8, 8, 8, 8, 8]), ...rows('Spike', [2, 2, 2, 2, 2, 9]), ...rows('Good', [1, 2, 1, 2, 1, 2])], { target: 500, window: 3 });
  const by = Object.fromEntries(a.suppliers.map((s) => [s.name, s]));
  assert.equal(by.High.status, 'alarm'); close(by.High.recentPpm, 800, 1e-9);
  assert.equal(by.Spike.status, 'watch'); close(by.Spike.recentPpm, 433.33, 0.01);
  assert.match(by.Spike.reasons.join(' '), /Jun 2026 PPM above target/);
  assert.equal(by.Good.status, 'ok'); assert.equal(by.Good.trend, 'flat');
  assert.deepEqual(a.suppliers.map((s) => s.name), ['High', 'Spike', 'Good']);
});

test('worked example on the page', () => {
  const a = analyse(parseReceipts(exampleReceipts()).rows, { target: EXAMPLE_TARGET, window: 3 });
  assert.equal(a.total.received, 480000); assert.equal(a.total.rejected, 287);
  close(a.total.ppm, 597.9, 0.05); close(a.total.recentPpm, 583.3, 0.05);
  const by = Object.fromEntries(a.suppliers.map((s) => [s.name.split(' ')[1], s]));
  assert.equal(by.Forgings.status, 'alarm'); close(by.Forgings.recentPpm, 1200, 1e-9); close(by.Forgings.priorPpm, 400, 1e-9); assert.equal(by.Forgings.trend, 'worse');
  assert.deepEqual(by.Forgings.spikes, ['2026-11']);
  assert.equal(by.Forgings.defects[0].name, 'Crack'); assert.equal(by.Forgings.defects[0].qty, 68);
  assert.equal(by.Fasteners.status, 'watch'); close(by.Fasteners.recentPpm, 483.3, 0.05); close(by.Fasteners.monthly[5].ppm, 900, 1e-9);
  assert.equal(by.Plastics.status, 'ok'); close(by.Plastics.recentPpm, 416.7, 0.05); assert.equal(by.Plastics.trend, 'better');
  assert.equal(by.Castings.status, 'ok'); close(by.Castings.recentPpm, 233.3, 0.05);
  assert.equal(a.alarm, 1); assert.equal(a.watch, 1); assert.equal(a.ok, 2);
});
