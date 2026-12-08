// Process capability indices.
// Cp, Cpk, Cpu, Cpl: NIST/SEMATECH e-Handbook 6.1.6 https://itl.nist.gov/div898/handbook/pmc/section1/pmc16.htm
// Within sigma for individual values = average moving range / 1.128 (d2 for n = 2):
// NIST/SEMATECH e-Handbook 6.3.2.2 https://itl.nist.gov/div898/handbook/pmc/section3/pmc322.htm
// Pp/Ppk use the overall sample standard deviation (n - 1).

export const D2_N2 = 1.128;

export function parseValues(text) {
  const tokens = String(text).split(/[\s,;\t]+/).filter(Boolean);
  const values = [];
  const rejected = [];
  for (const t of tokens) {
    const n = Number(t.replace(/^﻿/, ''));
    if (Number.isFinite(n)) values.push(n); else rejected.push(t);
  }
  return { values, rejected };
}

export function describe(values) {
  const n = values.length;
  if (n < 2) return null;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const variance = values.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1);
  const overallSigma = Math.sqrt(variance);
  let mrSum = 0;
  for (let i = 1; i < n; i++) mrSum += Math.abs(values[i] - values[i - 1]);
  const avgMovingRange = mrSum / (n - 1);
  const withinSigma = avgMovingRange / D2_N2;
  return { n, mean, overallSigma, avgMovingRange, withinSigma, min: Math.min(...values), max: Math.max(...values) };
}

// Indices from a mean and sigma. Either limit may be null for a one-sided spec.
export function indices({ mean, sigma, usl = null, lsl = null }) {
  if (!(sigma > 0)) return null;
  const upper = usl === null ? null : (usl - mean) / (3 * sigma);
  const lower = lsl === null ? null : (mean - lsl) / (3 * sigma);
  const spread = usl !== null && lsl !== null ? (usl - lsl) / (6 * sigma) : null;
  const sides = [upper, lower].filter((v) => v !== null);
  return { spread, upper, lower, k: sides.length ? Math.min(...sides) : null };
}

export function capability(values, { usl = null, lsl = null }) {
  const errors = [];
  if (usl === null && lsl === null) errors.push('Enter at least one specification limit');
  if (usl !== null && lsl !== null && usl <= lsl) errors.push('USL must be greater than LSL');
  if (values.length < 2) errors.push('Enter at least 2 measurements');
  if (errors.length) return { ok: false, errors };
  const d = describe(values);
  const warnings = [];
  if (d.n < 30) warnings.push(`Only ${d.n} values: capability estimates from fewer than about 30 values are very uncertain.`);
  const within = indices({ mean: d.mean, sigma: d.withinSigma, usl, lsl });
  const overall = indices({ mean: d.mean, sigma: d.overallSigma, usl, lsl });
  if (!within || !overall) return { ok: false, errors: ['All values are identical, so variation is 0 and indices cannot be calculated'] };
  return {
    ok: true,
    warnings,
    stats: d,
    cp: within.spread, cpk: within.k, cpu: within.upper, cpl: within.lower,
    pp: overall.spread, ppk: overall.k, ppu: overall.upper, ppl: overall.lower,
  };
}
