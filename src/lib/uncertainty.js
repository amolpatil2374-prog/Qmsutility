// Measurement uncertainty budget (GUM, JCGM 100:2008; EA-4/02 M:2022). Runs in the browser and in Node tests.
// Model: y = f(x1..xN) with uncorrelated inputs, first-order (linear) propagation:
//   u_i(y) = |c_i| · u(x_i)          u_c(y) = √Σ u_i(y)²
//   ν_eff = u_c⁴ ÷ Σ (u_i(y)⁴ ÷ ν_i)        (Welch-Satterthwaite, GUM G.4.1; truncated to the lower integer)
//   U = k · u_c,  k = t_p(ν_eff)            (GUM G.3, G.6.4; EA-4/02 Annex E)
import { ibeta } from './grr.js';

const SQRT3 = Math.sqrt(3), SQRT6 = Math.sqrt(6), SQRT2 = Math.SQRT2;

// How an entered value becomes a standard uncertainty u(x) = value ÷ divisor.
export const DISTRIBUTIONS = {
  typeA: { label: 'Type A: std dev of n readings', short: 'Type A (s, n)', kind: 'A', help: 'Value = experimental standard deviation s; n = number of readings averaged. u = s ÷ √n, ν = n − 1.' },
  normal: { label: 'Normal: U and k from a certificate', short: 'Normal (U, k)', kind: 'B', help: 'Value = expanded uncertainty U; k = its coverage factor. u = U ÷ k.' },
  rectangular: { label: 'Rectangular: ± half-width a', short: 'Rectangular ±a', kind: 'B', help: 'Limits ±a with no value more likely than another (specification, drift limit). u = a ÷ √3.' },
  triangular: { label: 'Triangular: ± half-width a', short: 'Triangular ±a', kind: 'B', help: 'Values near the centre more likely than near ±a. u = a ÷ √6.' },
  ushaped: { label: 'U-shaped: ± half-width a', short: 'U-shaped ±a', kind: 'B', help: 'Values near ±a most likely, e.g. a sine-wave temperature cycle or mismatch. u = a ÷ √2.' },
  resolution: { label: 'Resolution: one digit or scale step', short: 'Resolution step', kind: 'B', help: 'Value = the resolution r (last digit). Rectangular with half-width r ÷ 2, so u = r ÷ (2√3).' },
  standard: { label: 'Standard uncertainty (already k = 1)', short: 'Standard u', kind: 'B', help: 'Value is already a standard uncertainty. u = value.' },
};
export const DIST_KEYS = Object.keys(DISTRIBUTIONS);

// Divisor applied to the entered value.
export function divisor(dist, { k = 2, n = 1 } = {}) {
  switch (dist) {
    case 'typeA': return Math.sqrt(n);
    case 'normal': return k;
    case 'rectangular': return SQRT3;
    case 'triangular': return SQRT6;
    case 'ushaped': return SQRT2;
    case 'resolution': return 2 * SQRT3;
    case 'standard': return 1;
    default: return NaN;
  }
}

// ---------- statistics ----------
const sum = (a) => a.reduce((x, y) => x + y, 0);

/** Type A from repeated readings. m = readings averaged in the reported result (default n). */
export function typeA(values, { m } = {}) {
  const x = values.filter((v) => Number.isFinite(v));
  const n = x.length;
  if (n < 2) return { ok: false, error: 'Enter at least 2 readings' };
  const mean = sum(x) / n;
  const s = Math.sqrt(sum(x.map((v) => (v - mean) ** 2)) / (n - 1));
  const avg = m && m > 0 ? Math.floor(m) : n;
  return { ok: true, n, mean, s, m: avg, u: s / Math.sqrt(avg), dof: n - 1, min: Math.min(...x), max: Math.max(...x) };
}

/** Readings pasted as text: numbers separated by spaces, tabs, new lines or semicolons (decimal comma allowed if no other commas act as separators). */
export function parseReadings(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const tokens = raw.split(/[\s;]+|,(?=\s)/).filter(Boolean);
  return tokens.map((t) => Number(/^-?\d+,\d+$/.test(t) ? t.replace(',', '.') : t)).filter((v) => Number.isFinite(v));
}

// Lower regularized incomplete gamma P(a, x) (Numerical Recipes gser/gcf).
function gammaP(a, x) {
  if (x <= 0) return 0;
  const lg = logGammaFn(a);
  if (x < a + 1) {
    let ap = a, del = 1 / a, s = del;
    for (let i = 0; i < 500; i++) { ap += 1; del *= x / ap; s += del; if (Math.abs(del) < Math.abs(s) * 1e-15) break; }
    return s * Math.exp(-x + a * Math.log(x) - lg);
  }
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - a); b += 2;
    d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-15) break;
  }
  return 1 - Math.exp(-x + a * Math.log(x) - lg) * h;
}
function logGammaFn(x) {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x, tmp = x + 5.5; tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015; for (const k of c) ser += k / ++y;
  return -tmp + Math.log(2.5066282746310005 * ser / x);
}

/** Probability that |Z| ≤ z for a standard normal Z. */
export const normalCentral = (z) => (z <= 0 ? 0 : gammaP(0.5, (z * z) / 2));
/** Probability that |T| ≤ t for Student's t with ν degrees of freedom (ν = Infinity gives the normal). */
export function tCentral(t, dof) {
  if (!(t > 0)) return 0;
  if (!Number.isFinite(dof)) return normalCentral(t);
  return 1 - ibeta(dof / 2, 0.5, dof / (dof + t * t));
}
/** Coverage factor: t such that P(|T| ≤ t) = p (GUM G.3, Table G.2; EA-4/02 Table E.1). */
export function tQuantile(p, dof = Infinity) {
  if (!(p > 0 && p < 1)) return NaN;
  if (Number.isFinite(dof) && !(dof > 0)) return NaN;
  let lo = 0, hi = 10;
  while (tCentral(hi, dof) < p) { hi *= 2; if (hi > 1e9) return Infinity; }
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (tCentral(mid, dof) < p) lo = mid; else hi = mid;
    if (hi - lo < 1e-12 * hi) break;
  }
  return (lo + hi) / 2;
}

// ---------- rounding (ILAC P14:09/2020 §5.3; GUM 7.2.6) ----------
/** Round to `sig` significant digits. mode 'usual' = normal rounding; 'up' = never round down. */
export function roundSig(v, { sig = 2, mode = 'usual' } = {}) {
  if (!Number.isFinite(v) || v === 0) return { value: v, decimals: 0 };
  const mag = Math.floor(Math.log10(Math.abs(v)));
  const decimals = sig - 1 - mag; // digits after the decimal point (may be negative)
  const f = 10 ** decimals;
  const scaled = v * f;
  // Guard against binary noise such as 0.058 × 1000 = 57.99999999.
  const nearInt = Math.round(scaled);
  const exact = Math.abs(scaled - nearInt) < 1e-9 * Math.max(1, Math.abs(scaled));
  let r = mode === 'up' && !exact ? Math.ceil(scaled) : nearInt;
  // 9.96 → 10: one more digit in front, still `sig` significant digits.
  let value = r / f, dec = decimals;
  if (Math.abs(r) >= 10 ** sig) { dec = decimals - 1; value = Math.round(value * 10 ** dec) / 10 ** dec; }
  value = Number(value.toFixed(Math.max(0, dec)));
  return { value, decimals: Math.max(0, dec) };
}
/** Text of a rounded value, keeping trailing zeros (e.g. 0.050). */
export function fmtRounded(v, opts) {
  const r = roundSig(v, opts);
  return Number.isFinite(r.value) ? r.value.toFixed(r.decimals) : '–';
}
/** Round a result value to the same last decimal place as its rounded uncertainty. */
export function roundResult(y, decimals) { return Number.isFinite(y) ? y.toFixed(Math.max(0, decimals)) : ''; }

// ---------- budget ----------
const num = (v) => (v === '' || v === null || v === undefined ? NaN : Number(v));

/**
 * One input quantity. Fields: name, dist (DIST_KEYS), value, k (normal), n (typeA), c (sensitivity, default 1),
 * dof (blank / Infinity = infinite; typeA default n − 1), readings (optional array for typeA: s and n are computed).
 */
export function component(raw, i = 0) {
  const name = String(raw.name || `Input ${i + 1}`).trim().slice(0, 120);
  const dist = DIST_KEYS.includes(raw.dist) ? raw.dist : 'rectangular';
  const errors = [];
  let value = Math.abs(num(raw.value)), n = Math.floor(num(raw.n)), k = num(raw.k), mean = null;
  if (dist === 'typeA' && Array.isArray(raw.readings) && raw.readings.length) {
    const a = typeA(raw.readings, { m: raw.m });
    if (a.ok) { value = a.s; n = a.m; mean = a.mean; if (!(num(raw.dof) > 0)) raw = { ...raw, dof: a.dof }; } else errors.push(`${name}: ${a.error}`);
  }
  if (!Number.isFinite(value)) errors.push(`${name}: enter a value`);
  if (dist === 'typeA' && !(n >= 1)) errors.push(`${name}: enter n, the number of readings`);
  if (dist === 'normal' && !(k > 0)) errors.push(`${name}: enter the coverage factor k from the certificate`);
  const cRaw = num(raw.c);
  const c = raw.c === '' || raw.c === undefined || raw.c === null ? 1 : cRaw;
  if (!Number.isFinite(c)) errors.push(`${name}: sensitivity coefficient must be a number`);
  const infDof = /^(∞|inf)/i.test(String(raw.dof ?? '').trim());
  let dof = infDof ? Infinity : num(raw.dof);
  if (!(dof > 0)) dof = dist === 'typeA' && n >= 2 ? n - 1 : Infinity;
  const div = divisor(dist, { k, n });
  const u = value / div;
  const ui = Math.abs(c) * u;
  return { name, dist, kind: DISTRIBUTIONS[dist].kind, value, k: dist === 'normal' ? k : null, n: dist === 'typeA' ? n : null, c, divisor: div, u, ui, dof, mean, unitIn: String(raw.unitIn || '').slice(0, 20), errors };
}

export const COVERAGE = {
  p9545: { label: '≈95 % (95.45 %): k from ν_eff, EA-4/02', p: 0.9545 },
  p95: { label: '95 %: k = t95(ν_eff), GUM', p: 0.95 },
  p99: { label: '99 %: k = t99(ν_eff)', p: 0.99 },
  k2: { label: 'k = 2 (only when ν_eff is large)', k: 2 },
  custom: { label: 'Other k', k: null },
};

/**
 * Full budget. opts: { coverage: key of COVERAGE, k (for custom), round: 'usual'|'up', y (result value, optional) }.
 * Returns rows with shares, u_c, ν_eff, k, U (raw and rounded) and checks.
 */
export function budget(rawComponents, opts = {}) {
  const rows = rawComponents.map((c, i) => component(c, i));
  const errors = rows.flatMap((r) => r.errors);
  if (!rows.length) return { ok: false, errors: ['Add at least one uncertainty component'] };
  if (errors.length) return { ok: false, errors };
  const uc2 = sum(rows.map((r) => r.ui ** 2));
  const uc = Math.sqrt(uc2);
  if (!(uc > 0)) return { ok: false, errors: ['All contributions are zero: enter the uncertainty values'] };
  rows.forEach((r) => { r.share = r.ui ** 2 / uc2; });
  const denom = sum(rows.map((r) => (Number.isFinite(r.dof) && r.ui > 0 ? r.ui ** 4 / r.dof : 0)));
  const veffRaw = denom > 0 ? uc2 ** 2 / denom : Infinity;
  const veff = Number.isFinite(veffRaw) ? Math.max(1, Math.floor(veffRaw + 1e-9)) : Infinity; // truncate (GUM G.6.4, EA-4/02 E.2)
  const cov = COVERAGE[opts.coverage] ? opts.coverage : 'p9545';
  let k, p = COVERAGE[cov].p ?? null;
  if (cov === 'k2') k = 2;
  else if (cov === 'custom') k = num(opts.k);
  else k = tQuantile(p, veff);
  if (!(k > 0)) return { ok: false, errors: ['Enter a coverage factor k greater than 0'] };
  if (cov === 'k2' || cov === 'custom') p = tCentral(k, veff); // coverage this k gives with ν_eff

  // Checks
  const sorted = [...rows].sort((a, b) => b.ui - a.ui);
  const top = sorted[0];
  const uR = Math.sqrt(sum(sorted.slice(1).map((r) => r.ui ** 2)));
  const ratio = top.ui > 0 ? uR / top.ui : Infinity;
  const notes = [];
  // EA-4/02 M:2022 S9: one dominant rectangular term (u_R ÷ u_1 ≤ 0.3) makes the result close to rectangular;
  // then k = p·√3 (1.65 for 95 %) rather than a t-factor.
  const rectLike = ['rectangular', 'resolution'].includes(top.dist);
  let dominant = null;
  if (rows.length >= 1 && rectLike && ratio <= 0.3) {
    const pp = p > 0 && p < 1 ? p : 0.95;
    const kRect = pp * SQRT3;
    dominant = { name: top.name, ratio, k: kRect, U: kRect * uc, p: pp };
  }
  // Apply the dominant-rectangular rule unless switched off or k was fixed by the user.
  let rule = null;
  if (dominant && opts.dominantRule !== false && cov !== 'custom' && cov !== 'k2') { k = dominant.k; rule = 'dominant-rectangular'; }
  const U = k * uc;
  const rnd = roundSig(U, { mode: opts.round === 'up' ? 'up' : 'usual' });
  const fewA = rows.filter((r) => r.dist === 'typeA' && r.n !== null && r.n < 10 && r.share > 0.1 && Number.isFinite(r.dof));
  if (fewA.length) notes.push(`${fewA.map((r) => r.name).join(', ')}: fewer than 10 readings with a large share, so ν_eff is used for k (EA-4/02 §5.3).`);
  return {
    ok: true, errors: [], rows, uc, uc2, veff, veffRaw, k, p, coverage: cov, U,
    Urounded: rnd.value, decimals: rnd.decimals, Utext: Number.isFinite(rnd.value) ? rnd.value.toFixed(rnd.decimals) : '–',
    top: { name: top.name, share: top.share }, dominant, rule, ratio, notes,
    yText: Number.isFinite(num(opts.y)) ? roundResult(num(opts.y), rnd.decimals) : '',
  };
}

/** Pasted budget rows from Excel: name, distribution, value, k or n, c, dof (tab or semicolon separated). */
export function parseBudget(text) {
  const out = [], errors = [];
  const alias = { a: 'typeA', 'type a': 'typeA', typea: 'typeA', normal: 'normal', gaussian: 'normal', rect: 'rectangular', rectangular: 'rectangular', uniform: 'rectangular',
    tri: 'triangular', triangular: 'triangular', u: 'ushaped', 'u-shaped': 'ushaped', ushaped: 'ushaped', arcsine: 'ushaped', res: 'resolution', resolution: 'resolution', standard: 'standard', std: 'standard' };
  String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).forEach((line, i) => {
    const cells = line.split(/\t|;/).map((s) => s.trim());
    if (i === 0 && cells.length > 2 && !Number.isFinite(Number(cells[2]))) return; // header row
    const dist = alias[(cells[1] || '').toLowerCase()];
    if (!dist) { errors.push(`Row ${i + 1}: distribution "${cells[1] || ''}" not recognised`); return; }
    const extra = cells[3] ?? '';
    out.push({ name: cells[0], dist, value: cells[2], k: dist === 'normal' ? extra : '', n: dist === 'typeA' ? extra : '', c: cells[4] ?? '', dof: cells[5] ?? '' });
  });
  return { rows: out, errors };
}
