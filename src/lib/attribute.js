// Attribute agreement analysis (MSA for pass/fail or graded inspection).
// Within appraiser, each appraiser vs standard, between appraisers, all vs standard; percent
// agreement with exact (Clopper-Pearson) 95% intervals, Fleiss' kappa, Cohen's kappa, and for
// two-category studies the effectiveness, miss rate and false alarm rate used in automotive MSA.
import { ibeta } from './grr.js';

const norm = (v) => String(v ?? '').trim().toUpperCase();

/** Fleiss' kappa. subjects: array of arrays of category labels; every subject must have the same number (≥ 2) of ratings. */
export function fleissKappa(subjects) {
  const N = subjects.length;
  if (!N) return null;
  const n = subjects[0].length;
  if (n < 2 || subjects.some((s) => s.length !== n)) return null;
  const cats = [...new Set(subjects.flat().map(norm))];
  const totals = Object.fromEntries(cats.map((c) => [c, 0]));
  let Pbar = 0;
  for (const s of subjects) {
    const counts = {};
    for (const r of s) { const c = norm(r); counts[c] = (counts[c] || 0) + 1; totals[c]++; }
    Pbar += (Object.values(counts).reduce((a, x) => a + x * x, 0) - n) / (n * (n - 1));
  }
  Pbar /= N;
  const Pe = cats.reduce((a, c) => a + (totals[c] / (N * n)) ** 2, 0);
  if (Pe >= 1) return Pbar >= 1 ? 1 : null; // every rating in one category: kappa is undefined unless all agree
  return (Pbar - Pe) / (1 - Pe);
}

/** Cohen's kappa for paired ratings [[a, b], ...]. */
export function cohenKappa(pairs) {
  const n = pairs.length;
  if (!n) return null;
  const cats = [...new Set(pairs.flat().map(norm))];
  let agree = 0; const ra = {}, rb = {};
  for (const [a, b] of pairs) { const x = norm(a), y = norm(b); if (x === y) agree++; ra[x] = (ra[x] || 0) + 1; rb[y] = (rb[y] || 0) + 1; }
  const po = agree / n;
  const pe = cats.reduce((s, c) => s + ((ra[c] || 0) / n) * ((rb[c] || 0) / n), 0);
  if (pe >= 1) return po >= 1 ? 1 : null;
  return (po - pe) / (1 - pe);
}

function betaInv(p, a, b) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 100; i++) { const mid = (lo + hi) / 2; if (ibeta(a, b, mid) < p) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
/** Exact (Clopper-Pearson) confidence interval for x successes out of n. */
export function exactCI(x, n, conf = 0.95) {
  if (!n) return [null, null];
  const a = (1 - conf) / 2;
  return [x === 0 ? 0 : betaInv(a, x, n - x + 1), x === n ? 1 : betaInv(1 - a, x + 1, n - x)];
}

/**
 * Parse a study pasted from Excel: one row per part — part, [standard], then each appraiser's trials in turn.
 * A header row (first cell not a part id followed by ratings, e.g. "Part") gives appraiser names.
 */
export function parseAttributeStudy(text, { appraisers = 3, trials = 2, hasStandard = true } = {}) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim());
  const rows = lines.map((l) => (l.includes('\t') ? l.split('\t') : l.split(/\s*[,;]\s*|\s+/)).map((c) => c.trim()));
  const width = 1 + (hasStandard ? 1 : 0) + appraisers * trials;
  let names = Array.from({ length: appraisers }, (_, i) => String.fromCharCode(65 + i));
  if (rows.length && /^(part|sample|item|no\.?|#|id)\b/i.test(rows[0][0] || '')) {
    const head = rows.shift();
    const off = hasStandard ? 2 : 1;
    const got = names.map((d, i) => (head[off + i * trials] || '').replace(/[\s_-]*(trial\s*)?\d+$/i, '').trim() || d);
    if (new Set(got).size === got.length) names = got;
  }
  const errors = [];
  const parts = [], standard = [], data = names.map(() => []);
  rows.forEach((r, i) => {
    if (r.length < width || r.slice(0, width).some((c) => c === '')) { errors.push(`Row ${i + 1} has ${r.filter((c) => c !== '').length} values; expected ${width}`); return; }
    parts.push(r[0]);
    if (hasStandard) standard.push(r[1]);
    const off = hasStandard ? 2 : 1;
    names.forEach((_, a) => data[a].push(r.slice(off + a * trials, off + (a + 1) * trials)));
  });
  if (errors.length > 3) errors.splice(3, errors.length - 3, `…and more rows with the wrong number of values`);
  if (!errors.length && parts.length < 2) errors.push('Enter at least 2 parts (20 to 50 is usual)');
  if (appraisers < 1) errors.push('Use at least 1 appraiser');
  return errors.length ? { ok: false, errors } : { ok: true, errors: [], parts, standard: hasStandard ? standard : null, appraisers: names, trials, data };
}

const share = (x, n) => ({ matched: x, n, pct: n ? x / n : null, ci: exactCI(x, n) });

/** Analyse a parsed study. good: the category that means "acceptable" (enables miss / false alarm rates for 2-category studies). */
export function analyseAttribute(study, { good = null } = {}) {
  const { parts, standard, appraisers, trials, data } = study;
  const P = parts.length;
  const cats = [...new Set([...(standard || []), ...data.flat(2)].map(norm))].sort();
  const within = appraisers.map((name, a) => {
    const x = data[a].filter((tr) => new Set(tr.map(norm)).size === 1).length;
    return { name, ...share(x, P), kappa: trials > 1 ? fleissKappa(data[a]) : null };
  });
  const vsStandard = standard ? appraisers.map((name, a) => {
    const x = data[a].filter((tr, p) => tr.every((v) => norm(v) === norm(standard[p]))).length;
    const pairs = data[a].flatMap((tr, p) => tr.map((v) => [v, standard[p]]));
    return { name, ...share(x, P), kappa: cohenKappa(pairs) };
  }) : null;
  const all = parts.map((_, p) => data.flatMap((d) => d[p]));
  const between = appraisers.length > 1 ? { ...share(all.filter((r) => new Set(r.map(norm)).size === 1).length, P), kappa: fleissKappa(all) } : null;
  const allVsStandard = standard ? { ...share(all.filter((r, p) => r.every((v) => norm(v) === norm(standard[p]))).length, P), kappa: cohenKappa(all.flatMap((r, p) => r.map((v) => [v, standard[p]]))) } : null;
  // Two categories with a standard: effectiveness (parts always rated correctly), miss rate
  // (bad parts rated good) and false alarm rate (good parts rated bad), per appraiser.
  let decisions = null;
  if (standard && cats.length === 2 && good && cats.includes(norm(good))) {
    const g = norm(good);
    const goodParts = standard.filter((s) => norm(s) === g).length, badParts = P - goodParts;
    decisions = appraisers.map((name, a) => {
      let miss = 0, fa = 0;
      data[a].forEach((tr, p) => tr.forEach((v) => {
        if (norm(standard[p]) !== g && norm(v) === g) miss++;
        if (norm(standard[p]) === g && norm(v) !== g) fa++;
      }));
      const eff = vsStandard[a].pct;
      const missRate = badParts ? miss / (badParts * trials) : null, faRate = goodParts ? fa / (goodParts * trials) : null;
      return { name, effectiveness: eff, missRate, falseAlarmRate: faRate, misses: miss, falseAlarms: fa, verdict: decisionVerdict(eff, missRate, faRate) };
    });
  }
  return { parts: P, trials, categories: cats, within, vsStandard, between, allVsStandard, decisions };
}

/** Automotive MSA decision guidance for attribute systems (AIAG MSA 4th ed., ch. III-C). */
export function decisionVerdict(eff, miss, fa) {
  const ok = (x, lim) => x === null || x <= lim;
  if (eff === null) return null;
  if (eff >= 0.9 && ok(miss, 0.02) && ok(fa, 0.05)) return 'acceptable';
  if (eff >= 0.8 && ok(miss, 0.05) && ok(fa, 0.1)) return 'marginal';
  return 'unacceptable';
}
/** Common kappa reading: ≥ 0.75 good, 0.40–0.75 fair, < 0.40 poor. */
export const kappaBand = (k) => (k === null || !Number.isFinite(k) ? null : k >= 0.75 ? 'good' : k >= 0.4 ? 'fair' : 'poor');
