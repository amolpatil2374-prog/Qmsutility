// Gauge R&R (crossed study: every operator measures every part the same number of times).
// Two methods:
//   - Average and Range (AIAG MSA): EV = R̄ × K1, AV = √((X̄diff × K2)² − EV²/(n·r)), PV = Rp × K3,
//     where K = 1/d2* (Duncan, Quality Control and Industrial Statistics, Table D3).
//   - ANOVA: two-way crossed random-effects model with the part × operator interaction.
//     Variance components from expected mean squares; negative estimates are set to 0.
// All results are standard deviations (1σ). "Study variation" multiplies by 6 (or 5.15 if chosen).
// Checked in tests against SAS/QC User's Guide, Gauge R&R Example "Gasket Thickness".

// 1/d2* for subgroup size m (rows) with g = 1 subgroup, from Duncan Table D3; used for K2 (m = operators) and K3 (m = parts).
const K_SINGLE = { 2: 0.7071, 3: 0.5231, 4: 0.4467, 5: 0.403, 6: 0.3742, 7: 0.3534, 8: 0.3375, 9: 0.3249, 10: 0.3146, 11: 0.3059, 12: 0.2982, 13: 0.2915, 14: 0.2855, 15: 0.2802 };
// 1/d2 for ranges of r trials with many subgroups (K1).
const K1 = { 2: 0.8862, 3: 0.5908, 4: 0.4857, 5: 0.4299 };

// ---------- input ----------
const isNum = (s) => s !== '' && s !== null && s !== undefined && /^[-+]?(\d+([.,]\d*)?|[.,]\d+)(e[-+]?\d+)?$/i.test(String(s).trim());
const toNum = (s) => +String(s).replace(',', '.');

// Accepts either
//  wide: one row per part: part label, then operator A trials, operator B trials, ... (ops × trials numbers)
//  long: one row per measurement: operator, part, value  (trial order = order of appearance)
// Returns { ok, errors, parts:[labels], operators:[labels], trials, data[o][p][t] }
export function parseStudy(text, { operators = 3, trials = 2 } = {}) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => l.split(l.includes('\t') ? '\t' : l.includes(';') ? ';' : l.includes(',') ? ',' : /\s+/).map((c) => c.trim()));
  const errors = [];
  if (!lines.length) return { ok: false, errors: ['Paste your measurements'] };
  const body = lines.filter((c) => c.some(isNum));
  const longLike = body.length && body.every((c) => c.length === 3 && isNum(c[2]) && !isNum(c[0]));
  if (longLike) {
    const ops = [], parts = [], cells = new Map();
    for (const [o, p, v] of body) {
      if (!ops.includes(o)) ops.push(o);
      if (!parts.includes(p)) parts.push(p);
      const k = o + '\u0000' + p; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(toNum(v));
    }
    const counts = [...cells.values()].map((v) => v.length), r = Math.min(...counts);
    if (cells.size !== ops.length * parts.length) errors.push('Every operator must measure every part');
    if (Math.max(...counts) !== r) errors.push('Every operator must measure each part the same number of times');
    if (errors.length) return { ok: false, errors };
    const data = ops.map((o) => parts.map((p) => cells.get(o + '\u0000' + p)));
    return finish({ parts, operators: ops, trials: r, data });
  }
  const need = operators * trials;
  const parts = [], data = Array.from({ length: operators }, () => []);
  for (const c of body) {
    const label = isNum(c[0]) && c.length === need ? null : c[0];
    const nums = (label === null ? c : c.slice(1)).filter((x) => x !== '');
    if (nums.length !== need || !nums.every(isNum)) { errors.push(`Row "${c.join(' ')}" needs ${need} numbers (${operators} operators × ${trials} trials)`); continue; }
    parts.push(label ?? String(parts.length + 1));
    for (let o = 0; o < operators; o++) data[o].push(nums.slice(o * trials, (o + 1) * trials).map(toNum));
  }
  if (errors.length) return { ok: false, errors: errors.slice(0, 3) };
  return finish({ parts, operators: Array.from({ length: operators }, (_, i) => String.fromCharCode(65 + i)), trials, data });
}
function finish(s) {
  const errors = [];
  if (s.parts.length < 2) errors.push('Measure at least 2 parts (10 is usual)');
  if (s.operators.length < 2) errors.push('Use at least 2 operators');
  if (s.trials < 2) errors.push('Each operator needs at least 2 trials per part');
  return errors.length ? { ok: false, errors } : { ok: true, errors: [], ...s };
}

// ---------- statistics helpers ----------
const sum = (a) => a.reduce((x, y) => x + y, 0);
const mean = (a) => sum(a) / a.length;
function logGamma(x) {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x, tmp = x + 5.5; tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015; for (const k of c) ser += k / ++y;
  return -tmp + Math.log(2.5066282746310005 * ser / x);
}
function betacf(a, b, x) {
  let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - (qab * x) / qap;
  if (Math.abs(d) < 1e-30) d = 1e-30; d = 1 / d; let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m; let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < 1e-30) d = 1e-30; c = 1 + aa / c; if (Math.abs(c) < 1e-30) c = 1e-30; d = 1 / d; h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < 1e-30) d = 1e-30; c = 1 + aa / c; if (Math.abs(c) < 1e-30) c = 1e-30; d = 1 / d;
    const del = d * c; h *= del; if (Math.abs(del - 1) < 3e-12) break;
  }
  return h;
}
export function ibeta(a, b, x) {
  if (x <= 0) return 0; if (x >= 1) return 1;
  const bt = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * betacf(a, b, x)) / a : 1 - (bt * betacf(b, a, 1 - x)) / b;
}
// Upper-tail probability of the F distribution.
export function fPValue(f, d1, d2) { return !(f > 0) ? 1 : ibeta(d2 / 2, d1 / 2, d2 / (d2 + d1 * f)); }

// ---------- methods ----------
export function averageRange(s) {
  const { data, trials: r } = s, k = data.length, n = data[0].length;
  const ranges = data.map((op) => op.map((t) => Math.max(...t) - Math.min(...t)));
  const rBarOp = ranges.map(mean), rBar = mean(rBarOp);
  const xBarOp = data.map((op) => mean(op.flat()));
  const xDiff = Math.max(...xBarOp) - Math.min(...xBarOp);
  const partMeans = data[0].map((_, p) => mean(data.map((op) => op[p]).flat()));
  const rp = Math.max(...partMeans) - Math.min(...partMeans);
  if (!K1[r] || !K_SINGLE[k] || !K_SINGLE[n]) return { ok: false, error: 'Average and Range method supports 2-5 trials, 2-15 operators and 2-15 parts. Use ANOVA.' };
  const ev = rBar * K1[r];
  const av = Math.sqrt(Math.max(0, (xDiff * K_SINGLE[k]) ** 2 - ev ** 2 / (n * r)));
  const grr = Math.hypot(ev, av), pv = rp * K_SINGLE[n], tv = Math.hypot(grr, pv);
  // Range chart check: ranges above UCL_R = D4 × R̄ suggest a measuring problem.
  const D4 = { 2: 3.267, 3: 2.574, 4: 2.282, 5: 2.114 }[r];
  const outOfControl = ranges.flatMap((op, o) => op.map((x, p) => ({ o, p, x }))).filter((c) => c.x > D4 * rBar + 1e-12);
  return { ok: true, method: 'range', ev, av, iv: null, grr, pv, tv, rBar, rBarOp, xBarOp, xDiff, rp, partMeans, uclR: D4 * rBar, outOfControl };
}

export function anova(s, { poolAlpha = null } = {}) {
  const { data, trials: r } = s, k = data.length, n = data[0].length, N = k * n * r;
  const all = data.flat(2), g = mean(all);
  const opMean = data.map((op) => mean(op.flat()));
  const partMean = data[0].map((_, p) => mean(data.map((op) => op[p]).flat()));
  const cell = data.map((op) => op.map(mean));
  const ssO = n * r * sum(opMean.map((m) => (m - g) ** 2));
  const ssP = k * r * sum(partMean.map((m) => (m - g) ** 2));
  let ssCells = 0; cell.forEach((op) => op.forEach((m) => (ssCells += r * (m - g) ** 2)));
  const ssI = ssCells - ssO - ssP;
  const ssT = sum(all.map((x) => (x - g) ** 2)), ssE = ssT - ssCells;
  const dfO = k - 1, dfP = n - 1, dfI = dfO * dfP, dfE = k * n * (r - 1);
  const msO = ssO / dfO, msP = ssP / dfP, msI = ssI / dfI, msE = ssE / dfE;
  const fI = msI / msE, pI = fPValue(fI, dfI, dfE);
  const rows = [
    { source: 'Part', df: dfP, ss: ssP, ms: msP, f: msP / msI, p: fPValue(msP / msI, dfP, dfI) },
    { source: 'Operator', df: dfO, ss: ssO, ms: msO, f: msO / msI, p: fPValue(msO / msI, dfO, dfI) },
    { source: 'Part × Operator', df: dfI, ss: ssI, ms: msI, f: fI, p: pI },
    { source: 'Repeatability', df: dfE, ss: ssE, ms: msE, f: null, p: null },
    { source: 'Total', df: N - 1, ss: ssT, ms: null, f: null, p: null },
  ];
  const pooled = poolAlpha !== null && pI > poolAlpha;
  let vE, vI, vO, vP, table = rows;
  if (pooled) {
    const dfR = dfI + dfE, msR = (ssI + ssE) / dfR;
    table = [
      { source: 'Part', df: dfP, ss: ssP, ms: msP, f: msP / msR, p: fPValue(msP / msR, dfP, dfR) },
      { source: 'Operator', df: dfO, ss: ssO, ms: msO, f: msO / msR, p: fPValue(msO / msR, dfO, dfR) },
      { source: 'Repeatability', df: dfR, ss: ssI + ssE, ms: msR, f: null, p: null },
      { source: 'Total', df: N - 1, ss: ssT, ms: null, f: null, p: null },
    ];
    vE = msR; vI = 0; vO = Math.max(0, (msO - msR) / (n * r)); vP = Math.max(0, (msP - msR) / (k * r));
  } else {
    vE = msE; vI = Math.max(0, (msI - msE) / r); vO = Math.max(0, (msO - msI) / (n * r)); vP = Math.max(0, (msP - msI) / (k * r));
  }
  const ev = Math.sqrt(vE), av = Math.sqrt(vO), iv = Math.sqrt(vI), grr = Math.sqrt(vE + vO + vI), pv = Math.sqrt(vP), tv = Math.sqrt(vE + vO + vI + vP);
  return { ok: true, method: 'anova', ev, av, iv, grr, pv, tv, table, pooled, interactionP: pI, variances: { repeatability: vE, operator: vO, interaction: vI, part: vP } };
}

// Summary percentages and verdict. tolerance (USL − LSL) is optional; k = study variation multiplier.
export function summarise(res, { tolerance = null, k = 6 } = {}) {
  const pct = (x) => (res.tv > 0 ? x / res.tv : null);
  const tol = tolerance > 0 ? (x) => (k * x) / tolerance : () => null;
  const rows = [['Repeatability (EV)', res.ev], ['Reproducibility (AV)', res.method === 'anova' ? Math.hypot(res.av, res.iv) : res.av], ...(res.method === 'anova' ? [['  Operator', res.av], ['  Part × operator', res.iv]] : []), ['Gauge R&R (GRR)', res.grr], ['Part-to-part (PV)', res.pv], ['Total variation (TV)', res.tv]]
    .map(([name, sd]) => ({ name, sd, studyVar: k * sd, pctStudy: pct(sd), pctContribution: res.tv > 0 ? (sd * sd) / (res.tv * res.tv) : null, pctTolerance: tol(sd) }));
  const pctGrr = pct(res.grr), pctTol = tol(res.grr);
  const ndc = res.grr > 0 ? Math.max(0, Math.floor(1.41 * (res.pv / res.grr))) : Infinity;
  const basis = pctTol !== null ? Math.max(pctGrr, pctTol) : pctGrr;
  const verdict = basis < 0.1 ? 'acceptable' : basis <= 0.3 ? 'marginal' : 'unacceptable';
  return { rows, pctGrr, pctTol, ndc, verdict, k };
}
