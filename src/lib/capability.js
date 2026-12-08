// Process capability indices.
// Cp, Cpk, Cpu, Cpl: NIST/SEMATECH e-Handbook 6.1.6 https://itl.nist.gov/div898/handbook/pmc/section1/pmc16.htm
// Within sigma for individual values = average moving range / 1.128 (d2 for n = 2):
// NIST/SEMATECH e-Handbook 6.3.2.2 https://itl.nist.gov/div898/handbook/pmc/section3/pmc322.htm
// Within sigma for subgroups = average range / d2 (NIST/SEMATECH e-Handbook 6.3.2.1
//   https://itl.nist.gov/div898/handbook/pmc/section3/pmc321.htm).
// Pp/Ppk use the overall sample standard deviation (n - 1).
// Expected PPM out of specification: normal tail areas beyond each limit.
// Normality check: Anderson-Darling statistic, NIST/SEMATECH e-Handbook 1.3.5.14
//   https://www.itl.nist.gov/div898/handbook/eda/section3/eda35e.htm, with Stephens' modification
//   A*2 = A2 (1 + 0.75/n + 2.25/n^2) for estimated mean and sigma; 5% critical value 0.752
//   (D'Agostino and Stephens, Goodness-of-Fit Techniques, 1986, table 4.7).

import { upperTail } from './sigma.js';
import { D2 } from './spc.js';

export const D2_N2 = 1.128;
export const AD_CRITICAL_5PCT = 0.752;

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

export function capability(values, { usl = null, lsl = null, subgroups = null }) {
  const errors = [];
  if (subgroups) {
    const n = subgroups[0]?.length;
    if (subgroups.length < 2) errors.push('Enter at least 2 subgroups (ideally 20 to 25)');
    else if (subgroups.some((g) => g.length !== n)) errors.push('Every subgroup row must have the same number of measurements');
    else if (!(n >= 2 && n <= 10)) errors.push('Subgroup size must be between 2 and 10');
    values = subgroups.flat();
  }
  if (usl === null && lsl === null) errors.push('Enter at least one specification limit');
  if (usl !== null && lsl !== null && usl <= lsl) errors.push('USL must be greater than LSL');
  if (values.length < 2) errors.push('Enter at least 2 measurements');
  if (errors.length) return { ok: false, errors };
  const d = describe(values);
  const warnings = [];
  if (d.n < 30) warnings.push(`Only ${d.n} values: capability estimates from fewer than about 30 values are very uncertain.`);
  let method = 'Average moving range ÷ 1.128';
  if (subgroups) {
    const k = subgroups[0].length;
    const rBar = subgroups.reduce((a, g) => a + Math.max(...g) - Math.min(...g), 0) / subgroups.length;
    d.rBar = rBar; d.subgroupSize = k; d.subgroups = subgroups.length;
    d.withinSigma = rBar / D2[k];
    method = `Average range ÷ d2 (${D2[k]}, subgroup size ${k})`;
    if (subgroups.length < 20) warnings.push(`Only ${subgroups.length} subgroups: 20 to 25 are usually expected for a capability study.`);
  }
  d.withinMethod = method;
  const within = indices({ mean: d.mean, sigma: d.withinSigma, usl, lsl });
  const overall = indices({ mean: d.mean, sigma: d.overallSigma, usl, lsl });
  if (!within || !overall) return { ok: false, errors: ['All values are identical, so variation is 0 and indices cannot be calculated'] };
  return {
    ok: true,
    warnings,
    stats: d,
    cp: within.spread, cpk: within.k, cpu: within.upper, cpl: within.lower,
    pp: overall.spread, ppk: overall.k, ppu: overall.upper, ppl: overall.lower,
    ppmWithin: expectedPpm({ mean: d.mean, sigma: d.withinSigma, usl, lsl }),
    ppmOverall: expectedPpm({ mean: d.mean, sigma: d.overallSigma, usl, lsl }),
    observedPpm: (values.filter((v) => (usl !== null && v > usl) || (lsl !== null && v < lsl)).length / d.n) * 1e6,
    normality: andersonDarling(values),
  };
}

// Expected parts per million outside the limits for a normal process with this mean and sigma.
export function expectedPpm({ mean, sigma, usl = null, lsl = null }) {
  if (!(sigma > 0)) return null;
  const above = usl === null ? 0 : upperTail((usl - mean) / sigma);
  const below = lsl === null ? 0 : upperTail((mean - lsl) / sigma);
  return { above: above * 1e6, below: below * 1e6, total: (above + below) * 1e6 };
}

// Standard normal CDF, accurate to about 1e-7.
const phi = (z) => 1 - upperTail(z);

// Anderson-Darling test for normality with mean and sigma estimated from the data.
export function andersonDarling(values) {
  const n = values.length;
  if (n < 8) return null;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(values.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1));
  if (!(sd > 0)) return null;
  const y = [...values].sort((a, b) => a - b);
  const clamp = (p) => Math.min(1 - 1e-15, Math.max(1e-15, p));
  let S = 0;
  for (let i = 1; i <= n; i++) {
    const fi = clamp(phi((y[i - 1] - mean) / sd));
    const fj = clamp(phi((y[n - i] - mean) / sd));
    S += ((2 * i - 1) / n) * (Math.log(fi) + Math.log(1 - fj));
  }
  const a2 = -n - S;
  const a2star = a2 * (1 + 0.75 / n + 2.25 / (n * n));
  return { n, a2, a2star, critical: AD_CRITICAL_5PCT, normal: a2star <= AD_CRITICAL_5PCT };
}

// Pass / fail of a capability index against a required minimum.
export function verdict(index, minimum) {
  if (!Number.isFinite(index) || !Number.isFinite(minimum)) return null;
  return { pass: index >= minimum, index, minimum, margin: index - minimum };
}
