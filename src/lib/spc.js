// Shewhart control charts: X-bar and R, individuals and moving range (I-MR), and p chart.
// Formulas and the A2, D3, D4 table: NIST/SEMATECH e-Handbook 6.3.2.1
//   https://itl.nist.gov/div898/handbook/pmc/section3/pmc321.htm
// p chart: NIST/SEMATECH e-Handbook 6.3.3.2 https://itl.nist.gov/div898/handbook/pmc/section3/pmc332.htm
// Run rules (Western Electric): NIST/SEMATECH e-Handbook 6.3.2 https://itl.nist.gov/div898/handbook/pmc/section3/pmc32.htm
// d2 and d3 are the mean and standard deviation of the relative range of n normal values.

export const D2 = { 2: 1.128, 3: 1.693, 4: 2.059, 5: 2.326, 6: 2.534, 7: 2.704, 8: 2.847, 9: 2.970, 10: 3.078 };
export const D3_SD = { 2: 0.853, 3: 0.888, 4: 0.880, 5: 0.864, 6: 0.848, 7: 0.833, 8: 0.820, 9: 0.808, 10: 0.797 };

// A2, D3, D4 as tabulated by NIST (rounded to 3 decimals, as used in published examples).
export const TABLE = { 2: [1.880, 0, 3.267], 3: [1.023, 0, 2.575], 4: [0.729, 0, 2.282], 5: [0.577, 0, 2.115], 6: [0.483, 0, 2.004],
  7: [0.419, 0.076, 1.924], 8: [0.373, 0.136, 1.864], 9: [0.337, 0.184, 1.816], 10: [0.308, 0.223, 1.777] };

export function constants(n) {
  if (!TABLE[n]) return null;
  const [A2, D3, D4] = TABLE[n];
  return { n, d2: D2[n], A2, D3, D4 };
}
// The same constants derived from d2 and d3, used by the tests to check the table.
export function derivedConstants(n) {
  const d2 = D2[n], d3 = D3_SD[n];
  return { A2: 3 / (d2 * Math.sqrt(n)), D3: Math.max(0, 1 - (3 * d3) / d2), D4: 1 + (3 * d3) / d2 };
}

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

// Parses pasted rows of numbers (one subgroup per line, values separated by tabs, commas, semicolons or spaces).
export function parseRows(text) {
  const rows = [], rejected = [];
  String(text).split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t) return;
    const cells = t.split(/[\t,; ]+/).filter(Boolean);
    const nums = cells.map(Number);
    if (nums.every(Number.isFinite)) rows.push(nums); else rejected.push(i + 1);
  });
  return { rows, rejected };
}

// Western Electric rules 1, 4 (8 on one side) and the trend rule (6 rising or falling), from NIST 6.3.2.
export function runRules(values, center, ucl, lcl) {
  const flags = values.map(() => []);
  values.forEach((v, i) => {
    if (v > ucl || (lcl !== null && v < lcl)) flags[i].push('Beyond a control limit');
  });
  for (let i = 7; i < values.length; i++) {
    const w = values.slice(i - 7, i + 1);
    if (w.every((v) => v > center) || w.every((v) => v < center)) flags[i].push('8 in a row on one side of the centre line');
  }
  for (let i = 5; i < values.length; i++) {
    const w = values.slice(i - 5, i + 1);
    let up = true, down = true;
    for (let k = 1; k < w.length; k++) { if (!(w[k] > w[k - 1])) up = false; if (!(w[k] < w[k - 1])) down = false; }
    if (up || down) flags[i].push('6 in a row rising or falling');
  }
  return flags;
}

export function xbarR(subgroups) {
  const errors = [];
  if (subgroups.length < 2) errors.push('Enter at least 2 subgroups (ideally 20 to 25)');
  const n = subgroups[0]?.length;
  if (subgroups.some((g) => g.length !== n)) errors.push('Every subgroup must have the same number of measurements');
  if (n < 2 || n > 10) errors.push('Subgroup size must be between 2 and 10 for an X-bar and R chart');
  if (errors.length) return { ok: false, errors };
  const xbar = subgroups.map(mean);
  const ranges = subgroups.map((g) => Math.max(...g) - Math.min(...g));
  return { ok: true, ...xbarRFromSummary({ grandMean: mean(xbar), rBar: mean(ranges), n }), xbar, ranges };
}

export function xbarRFromSummary({ grandMean, rBar, n }) {
  const k = constants(n);
  const x = { center: grandMean, ucl: grandMean + k.A2 * rBar, lcl: grandMean - k.A2 * rBar };
  const r = { center: rBar, ucl: k.D4 * rBar, lcl: k.D3 * rBar };
  return { n, constants: k, x, r, sigma: rBar / k.d2 };
}

export function individuals(values) {
  if (values.length < 3) return { ok: false, errors: ['Enter at least 3 values (ideally 20 or more)'] };
  const mr = values.slice(1).map((v, i) => Math.abs(v - values[i]));
  const mrBar = mean(mr), xBar = mean(values);
  const sigma = mrBar / D2[2];
  return {
    ok: true, n: 1, mr, sigma,
    x: { center: xBar, ucl: xBar + 3 * sigma, lcl: xBar - 3 * sigma },
    r: { center: mrBar, ucl: constants(2).D4 * mrBar, lcl: 0 },
  };
}

// samples: [{ defectives, size }]. Limits vary with sample size when sizes differ.
export function pChart(samples) {
  const errors = [];
  if (samples.length < 2) errors.push('Enter at least 2 samples (ideally 20 to 25)');
  samples.forEach((s, i) => {
    if (!(s.size > 0) || !Number.isInteger(s.size)) errors.push(`Sample ${i + 1}: sample size must be a whole number above 0`);
    else if (!(s.defectives >= 0) || s.defectives > s.size) errors.push(`Sample ${i + 1}: defectives must be between 0 and the sample size`);
  });
  if (errors.length) return { ok: false, errors: errors.slice(0, 5) };
  const totalD = samples.reduce((a, s) => a + s.defectives, 0);
  const totalN = samples.reduce((a, s) => a + s.size, 0);
  const pBar = totalD / totalN;
  const points = samples.map((s) => {
    const half = 3 * Math.sqrt((pBar * (1 - pBar)) / s.size);
    return { p: s.defectives / s.size, ucl: Math.min(1, pBar + half), lcl: Math.max(0, pBar - half) };
  });
  return { ok: true, pBar, points, constantSize: samples.every((s) => s.size === samples[0].size) };
}
