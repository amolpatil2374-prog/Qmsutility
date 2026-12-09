// Calibration and measurement capability (CMC) per ILAC P14:09/2020. Runs in the browser and in Node tests.
// The lab enters the expanded uncertainty (≈95 %) it achieves for the best existing device at points across a
// range. The tool finds the smallest expression of an allowed form (ILAC P14 §4.2) that is not below any point:
//   constant      U = a
//   linear        U = a + b·|X|
//   root-sum-sq   U = √(a² + (b·X)²)
//   relative      U = b·|X|
// Each is a 2-variable linear programme in (A, B) ≥ 0 with A + B·g(x_i) ≥ h_i, minimising Σ(A + B·g(x_i)):
// linear/relative/constant use g = |x|, h = U; root-sum-square uses g = x², h = U², A = a², B = b².
import { roundSig } from './uncertainty.js';

export const FORMS = {
  constant: 'Single value: U = a',
  linear: 'Linear: U = a + b·X',
  rss: 'Root-sum-square: U = √(a² + (b·X)²)',
  relative: 'Relative: U = b·X',
};
export const FORM_KEYS = Object.keys(FORMS);

const num = (s) => Number(String(s).trim().replace(/^(-?\d+),(\d+)$/, '$1.$2'));

/** Points pasted from Excel: X, U[, range label]. Header row allowed. */
export function parsePoints(text) {
  const points = [], errors = [];
  String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).forEach((line, i) => {
    const cells = line.split(/\t|;|,(?!\d)|\s{2,}/).map((s) => s.trim()).filter((s) => s !== '');
    const x = num(cells[0]), U = num(cells[1]);
    if (!Number.isFinite(x) || !Number.isFinite(U)) { if (i > 0 || cells.length < 2) errors.push(`Line ${i + 1}: needs two numbers (X and U)`); return; }
    if (!(U > 0)) { errors.push(`Line ${i + 1}: U must be greater than 0`); return; }
    points.push({ x, U, range: (cells.slice(2).join(' ') || '').slice(0, 60) });
  });
  return { ok: points.length > 0 && !errors.length, points, errors };
}

const EPS = 1e-12;
function solveLp(g, h, { fixA = null, fixB = null } = {}) {
  // Candidates: vertices of the feasible region in (A, B) ≥ 0.
  const cands = [];
  const maxH = Math.max(...h);
  if (fixB === 0) return { A: maxH, B: 0 };
  if (fixA === 0) { const B = Math.max(...h.map((v, i) => (g[i] > 0 ? v / g[i] : Infinity))); return Number.isFinite(B) ? { A: 0, B } : null; }
  cands.push({ A: maxH, B: 0 });
  const Bonly = Math.max(...h.map((v, i) => (g[i] > 0 ? v / g[i] : Infinity)));
  if (Number.isFinite(Bonly)) cands.push({ A: 0, B: Bonly });
  for (let i = 0; i < g.length; i++) {
    for (let j = i + 1; j < g.length; j++) {
      if (Math.abs(g[i] - g[j]) < EPS) continue;
      const B = (h[j] - h[i]) / (g[j] - g[i]), A = h[i] - B * g[i];
      if (A >= -EPS && B >= -EPS) cands.push({ A: Math.max(0, A), B: Math.max(0, B) });
    }
    // Line through one point with A = 0 or B = 0 already covered above.
  }
  let best = null, bestObj = Infinity;
  for (const c of cands) {
    const feasible = g.every((gi, i) => c.A + c.B * gi >= h[i] * (1 - 1e-9) - EPS);
    if (!feasible) continue;
    const obj = g.reduce((s, gi) => s + c.A + c.B * gi, 0);
    if (obj < bestObj - 1e-15) { bestObj = obj; best = c; }
  }
  return best;
}

/** CMC value at X for coefficients {form, a, b}. */
export function cmcAt({ form, a = 0, b = 0 }, x) {
  const ax = Math.abs(x);
  if (form === 'constant') return a;
  if (form === 'linear') return a + b * ax;
  if (form === 'rss') return Math.sqrt(a * a + (b * x) ** 2);
  if (form === 'relative') return b * ax;
  return NaN;
}

/** Smallest envelope of one form over the points (unrounded). */
export function fitForm(points, form) {
  if (!points.length) return null;
  const xs = points.map((p) => p.x), Us = points.map((p) => p.U);
  let A, B;
  if (form === 'rss') {
    const s = solveLp(xs.map((x) => x * x), Us.map((u) => u * u));
    if (!s) return null; A = Math.sqrt(s.A); B = Math.sqrt(s.B);
  } else {
    const g = xs.map((x) => Math.abs(x));
    const s = solveLp(g, Us, form === 'constant' ? { fixB: 0 } : form === 'relative' ? { fixA: 0 } : {});
    if (!s) return null; A = s.A; B = s.B;
  }
  const fit = { form, a: form === 'relative' ? 0 : A, b: form === 'constant' ? 0 : B };
  fit.excess = points.reduce((s, p) => s + (cmcAt(fit, p.x) - p.U) / p.U, 0) / points.length; // mean relative margin
  return fit;
}

/** Round coefficients to two significant digits (ILAC P14 §5.3). mode 'up' keeps the envelope. */
export function roundFit(fit, mode = 'up') {
  const r = (v) => (v > 0 ? roundSig(v, { sig: 2, mode }) : { value: 0, decimals: 0 });
  const a = r(fit.a), b = r(fit.b);
  return { ...fit, a: a.value, b: b.value, aDecimals: a.decimals, bDecimals: b.decimals };
}

/**
 * Fit every range group. opts: { form: 'auto' | FORM_KEYS, round: 'up' | 'usual' }.
 * Returns { ok, ranges: [{ range, xmin, xmax, fit, rounded, rows, ok, alternatives }], errors }.
 */
export function fitCmc(points, { form = 'auto', round = 'up' } = {}) {
  if (!points.length) return { ok: false, errors: ['Enter at least one point (X and U)'] };
  const groups = new Map();
  for (const p of points) { const k = p.range || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); }
  const ranges = [];
  for (const [range, pts] of groups) {
    pts.sort((p, q) => p.x - q.x);
    const alternatives = FORM_KEYS.map((f) => fitForm(pts, f)).filter(Boolean)
      .filter((f) => !(f.form === 'relative' && pts.some((p) => p.x === 0)));
    let fit;
    if (form === 'auto') {
      // Prefer the tightest form; a simpler form wins if it is within 1 % of the best margin.
      const order = ['constant', 'relative', 'linear', 'rss'];
      const best = Math.min(...alternatives.map((f) => f.excess));
      fit = order.map((f) => alternatives.find((a) => a.form === f)).filter(Boolean).find((f) => f.excess <= best + 0.01);
    } else fit = alternatives.find((f) => f.form === form) || null;
    if (!fit) { ranges.push({ range, ok: false, error: `The ${FORMS[form] || form} form cannot cover these points (X = 0 needs a constant term)`, points: pts }); continue; }
    const rounded = roundFit(fit, round);
    const rows = pts.map((p) => { const c = cmcAt(rounded, p.x); return { x: p.x, U: p.U, cmc: c, margin: c - p.U, ok: c >= p.U * (1 - 1e-9) }; });
    ranges.push({ range, xmin: pts[0].x, xmax: pts.at(-1).x, fit, rounded, rows, ok: rows.every((r) => r.ok), alternatives, points: pts });
  }
  return { ok: ranges.every((r) => !r.error), ranges, errors: ranges.filter((r) => r.error).map((r) => r.error) };
}

/** ILAC P14 §5.5: a certificate may not state an uncertainty smaller than the CMC at that point. */
export function checkCertificate(ranges, x, U) {
  const r = ranges.find((g) => g.rounded && x >= g.xmin && x <= g.xmax) || null;
  if (!r) return { ok: null, reason: 'X is outside every range in the CMC (open or extrapolated ranges are not allowed).' };
  const cmc = cmcAt(r.rounded, x);
  return { ok: U >= cmc * (1 - 1e-9), cmc, range: r.range, reason: U >= cmc * (1 - 1e-9) ? 'Reported U is not smaller than the CMC.' : 'Reported U is smaller than the CMC: not allowed on an accredited certificate.' };
}

/** Text form of a fitted CMC, e.g. "0.00095 V + 26 × 10⁻⁶ · X". relStyle: 'micro' (µunit/unit as × 10⁻⁶) or 'percent'. */
export function cmcText(rounded, unit = '', relStyle = 'micro') {
  const u = unit ? ' ' + unit : '';
  const aT = rounded.a.toFixed(rounded.aDecimals);
  const rel = () => (relStyle === 'percent'
    ? `${fmtCoef(rounded.b * 100)} % of X`
    : `${fmtCoef(rounded.b * 1e6)} × 10⁻⁶ · X`);
  switch (rounded.form) {
    case 'constant': return `${aT}${u}`;
    case 'linear': return `${aT}${u} + ${rel()}`;
    case 'rss': return `√((${aT}${u})² + (${relStyle === 'percent' ? fmtCoef(rounded.b * 100) + ' % · X' : fmtCoef(rounded.b * 1e6) + ' × 10⁻⁶ · X'})²)`;
    case 'relative': return rel();
    default: return '';
  }
}
function fmtCoef(v) {
  if (!Number.isFinite(v) || v === 0) return '0';
  return Number(v.toPrecision(2)).toString();
}
