import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePoints, fitForm, fitCmc, cmcAt, cmcText, checkCertificate } from '../src/lib/cmc.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
// Worked example on the page, calculated by hand: U = 1.2, 2.0, 3.5 mV at 10, 50, 100 V.
const pts = parsePoints('X\tU\n10\t0.0012\n50\t0.0020\n100\t0.0035').points;

test('parses points with optional range names', () => {
  const p = parsePoints('1;0.1;low\n2;0.2;low\n10;0,5;high');
  assert.ok(p.ok); assert.equal(p.points.length, 3); assert.equal(p.points[2].U, 0.5); assert.equal(p.points[2].range, 'high');
  assert.equal(parsePoints('1\t-2').ok, false);
});

test('linear envelope through the end points (hand calculation)', () => {
  const f = fitForm(pts, 'linear');
  near(f.b, 0.0023 / 90, 1e-12, 'b'); near(f.a, 0.0012 - 10 * 0.0023 / 90, 1e-12, 'a');
  near(cmcAt(f, 50), 0.0022222, 1e-7, 'at 50 V');
  const r = fitCmc(pts, { form: 'linear', round: 'up' }).ranges[0];
  assert.equal(r.rounded.a, 0.00095); assert.equal(r.rounded.b, 0.000026);
  assert.ok(r.ok);
  assert.equal(cmcText(r.rounded, 'V'), '0.00095 V + 26 × 10⁻⁶ · X');
  assert.equal(cmcText(r.rounded, 'V', 'percent'), '0.00095 V + 0.0026 % of X');
});

test('other forms never fall below a point', () => {
  for (const form of ['constant', 'relative', 'rss']) {
    const r = fitCmc(pts, { form, round: 'up' }).ranges[0];
    assert.ok(r.ok, form);
    for (const p of pts) assert.ok(cmcAt(r.fit, p.x) >= p.U * (1 - 1e-9), `${form} at ${p.x}`);
  }
  assert.equal(fitForm(pts, 'constant').a, 0.0035);
  near(fitForm(pts, 'relative').b, 0.00012, 1e-15, 'relative');
  // Root-sum-square through (10, 1.2 mV) and (100, 3.5 mV) in squared space.
  const f = fitForm(pts, 'rss'), B = (0.0035 ** 2 - 0.0012 ** 2) / (100 ** 2 - 10 ** 2);
  near(f.b, Math.sqrt(B), 1e-12, 'rss b'); near(f.a, Math.sqrt(0.0012 ** 2 - B * 100), 1e-12, 'rss a');
});

test('best fit, sub-ranges and certificate check (ILAC P14 §5.5)', () => {
  const r = fitCmc(parsePoints('1\t0.1\tA\n2\t0.1\tA\n10\t1\tB\n20\t2\tB').points);
  assert.equal(r.ranges.length, 2);
  assert.equal(r.ranges[0].rounded.form, 'constant');
  assert.equal(r.ranges[1].rounded.form, 'relative');
  const lin = fitCmc(pts, { form: 'linear' }).ranges;
  assert.equal(checkCertificate(lin, 50, 0.0020).ok, false);
  assert.equal(checkCertificate(lin, 50, 0.0023).ok, true);
  assert.equal(checkCertificate(lin, 150, 0.01).ok, null);
  assert.equal(fitCmc(parsePoints('0\t0.1\n5\t0.2').points, { form: 'relative' }).ok, false);
});

test('usual rounding can fall below a point and is flagged', () => {
  const r = fitCmc(parsePoints('10\t0.00124\n100\t0.00341').points, { form: 'constant', round: 'usual' }).ranges[0];
  assert.equal(r.rounded.a, 0.0034); assert.equal(r.ok, false);
});
