// Supplier PPM dashboard: rejection PPM by supplier and month, trend, target status,
// a Laney p' chart for unusual months, and a defect Pareto.
// PPM = rejected / received x 1,000,000 (same definition as sigma.js and the PPM calculator).
// Laney p' chart: D. B. Laney (2002), "Improved control charts for attributes", Quality Engineering 14(4);
//   worked example: SPC for Excel, "Laney p' Control Chart"
//   https://www.spcforexcel.com/knowledge/attribute-control-charts/laney-p-control-chart/
//   z_i = (p_i - p̄) / σ_pi,  σ_pi = √(p̄(1 - p̄)/n_i),  σ_z = MR̄(z) / 1.128,  limits p̄ ± 3 σ_pi σ_z
import { parseDate } from './otd.js';

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const num = (v) => { const t = String(v ?? '').trim().replace(/,/g, ''); return t === '' ? null : Number(t); };

/** Month key 'YYYY-MM' from 2026-03, 2026-03-14, 14/03/2026, 03/2026, Mar-26, Mar 2026, March 2026 or an Excel serial. */
export function monthKey(s) {
  const t = String(s ?? '').trim();
  if (!t) return null;
  let m = t.match(/^(\d{4})[-/.](\d{1,2})$/);
  if (m) return +m[2] >= 1 && +m[2] <= 12 ? `${m[1]}-${String(+m[2]).padStart(2, '0')}` : null;
  m = t.match(/^(\d{1,2})[-/.](\d{4})$/);
  if (m) return +m[1] >= 1 && +m[1] <= 12 ? `${m[2]}-${String(+m[1]).padStart(2, '0')}` : null;
  m = t.match(/^([A-Za-z]{3})[a-z]*[\s\-'/]*(\d{2}|\d{4})$/);
  if (m && MON[m[1].toLowerCase()]) return `${m[2].length === 2 ? '20' + m[2] : m[2]}-${String(MON[m[1].toLowerCase()]).padStart(2, '0')}`;
  const ms = parseDate(t);
  return ms === null ? null : new Date(ms).toISOString().slice(0, 7);
}

export function monthLabel(key) {
  const [y, mo] = key.split('-');
  return `${Object.keys(MON)[+mo - 1].replace(/^./, (c) => c.toUpperCase())} ${y}`;
}

/**
 * Parse rows of: Supplier, Month (or receipt date), Received qty, Rejected qty, [Defect], [Part].
 * One row per receipt or per supplier-month; rows for the same supplier and month are added up.
 */
export function parseReceipts(text) {
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim());
  const rows = lines.map((l) => (l.includes('\t') ? l.split('\t') : l.split(/\s*[,;]\s*/)).map((c) => c.trim()));
  if (rows.length && !Number.isFinite(num(rows[0][2]))) rows.shift();
  const out = [], errors = [];
  rows.forEach((r, i) => {
    const month = monthKey(r[1]), received = num(r[2]), rejected = num(r[3]) ?? 0;
    const bad = !r[0] ? 'needs a supplier name' : !month ? `"${r[1] ?? ''}" is not a month or date` :
      !(Number.isFinite(received) && received >= 0) ? 'received quantity must be a number' :
      !(Number.isFinite(rejected) && rejected >= 0) ? 'rejected quantity must be 0 or more' : rejected > received ? 'rejected is more than received' : '';
    if (bad) { if (errors.length < 3) errors.push(`Row ${i + 1}: ${bad}`); return; }
    out.push({ supplier: r[0], month, received, rejected, defect: r[4] || '', part: r[5] || '' });
  });
  return { ok: out.length > 0 && !errors.length, rows: out, errors: out.length || errors.length ? errors : ['Paste rows of supplier, month, received, rejected (and optionally defect, part)'] };
}

export const ppm = (rejected, received) => (received > 0 ? (rejected / received) * 1e6 : null);

/** Laney p' chart. samples: [{ defectives, size }]. Needs 3 or more samples with size > 0. */
export function laneyP(samples) {
  const s = samples.filter((x) => x.size > 0);
  if (s.length < 3) return { ok: false, errors: ['Needs at least 3 months with receipts'] };
  const pBar = s.reduce((a, x) => a + x.defectives, 0) / s.reduce((a, x) => a + x.size, 0);
  const sd = (n) => Math.sqrt((pBar * (1 - pBar)) / n);
  if (pBar === 0) return { ok: true, pBar, sigmaZ: 0, mrBar: 0, points: s.map((x) => ({ p: 0, z: 0, ucl: 0, lcl: 0, above: false, below: false })) };
  const z = s.map((x) => (x.defectives / x.size - pBar) / sd(x.size));
  const mr = z.slice(1).map((v, i) => Math.abs(v - z[i]));
  const mrBar = mr.reduce((a, b) => a + b, 0) / mr.length;
  const sigmaZ = mrBar / 1.128;
  const points = s.map((x) => {
    const p = x.defectives / x.size, half = 3 * sd(x.size) * sigmaZ;
    const ucl = Math.min(1, pBar + half), lcl = Math.max(0, pBar - half);
    return { p, ucl, lcl, above: p > ucl, below: p < lcl && lcl > 0 };
  });
  points.forEach((pt, i) => { pt.z = z[i]; });
  return { ok: true, pBar, sigmaZ, mrBar, points };
}

function defectsOf(rows) {
  const m = new Map();
  for (const r of rows) if (r.rejected > 0) m.set(r.defect || '(not stated)', (m.get(r.defect || '(not stated)') || 0) + r.rejected);
  const total = [...m.values()].reduce((a, b) => a + b, 0);
  let cum = 0;
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([name, qty]) => { cum += qty; return { name, qty, share: qty / total, cum: cum / total }; });
}

/**
 * Status per supplier, using the last `window` months of the whole table:
 *   'alarm' = PPM over those months above target
 *   'watch' = within target, but the latest month is above target, a month in the window is above the Laney UCL,
 *             or PPM rose by more than 25% against the window before
 *   'ok'    = none of these
 */
export function analyse(rows, { target = 500, window = 3 } = {}) {
  const months = [...new Set(rows.map((r) => r.month))].sort();
  const recentSet = new Set(months.slice(-window)), priorSet = new Set(months.slice(-2 * window, -window));
  const bySup = new Map();
  for (const r of rows) { if (!bySup.has(r.supplier)) bySup.set(r.supplier, []); bySup.get(r.supplier).push(r); }
  const sum = (list, k) => list.reduce((a, r) => a + r[k], 0);
  const suppliers = [...bySup.entries()].map(([name, list]) => {
    const monthly = months.map((m) => { const l = list.filter((r) => r.month === m); const rec = sum(l, 'received'), rej = sum(l, 'rejected'); return { month: m, received: rec, rejected: rej, ppm: ppm(rej, rec) }; });
    const recent = list.filter((r) => recentSet.has(r.month)), prior = list.filter((r) => priorSet.has(r.month));
    const recentPpm = ppm(sum(recent, 'rejected'), sum(recent, 'received'));
    const priorPpm = priorSet.size ? ppm(sum(prior, 'rejected'), sum(prior, 'received')) : null;
    let trend = null;
    if (recentPpm !== null && priorPpm !== null) trend = priorPpm === 0 ? (recentPpm > 0 ? 'worse' : 'flat') : recentPpm > priorPpm * 1.25 ? 'worse' : recentPpm < priorPpm * 0.8 ? 'better' : 'flat';
    const withRec = monthly.filter((m) => m.received > 0);
    const chart = laneyP(withRec.map((m) => ({ defectives: m.rejected, size: m.received })));
    const spikes = chart.ok ? withRec.filter((m, i) => chart.points[i].above).map((m) => m.month) : [];
    const latest = withRec.at(-1) || null;
    const reasons = [];
    if (recentPpm !== null && recentPpm > target) reasons.push(`PPM over the last ${window} months is above target`);
    if (latest && latest.month === months.at(-1) && latest.ppm > target) reasons.push(`${monthLabel(latest.month)} PPM above target`);
    const recentSpikes = spikes.filter((m) => recentSet.has(m));
    if (recentSpikes.length) reasons.push(`Unusual month (above the p' chart limit): ${recentSpikes.map(monthLabel).join(', ')}`);
    if (trend === 'worse') reasons.push('Rising: PPM up more than 25% on the months before');
    const status = recentPpm === null ? 'none' : recentPpm > target ? 'alarm' : reasons.length ? 'watch' : 'ok';
    if (recentPpm === null) reasons.push(`No receipts in the last ${window} months`);
    return { name, monthly, received: sum(list, 'received'), rejected: sum(list, 'rejected'), ppm: ppm(sum(list, 'rejected'), sum(list, 'received')),
      recentPpm, priorPpm, trend, chart, spikes, status, reasons, defects: defectsOf(list), parts: [...new Set(list.map((r) => r.part).filter(Boolean))] };
  });
  const order = { alarm: 0, watch: 1, ok: 2, none: 3 };
  suppliers.sort((a, b) => order[a.status] - order[b.status] || (b.recentPpm ?? -1) - (a.recentPpm ?? -1));
  const monthly = months.map((m) => { const l = rows.filter((r) => r.month === m); return { month: m, received: sum(l, 'received'), rejected: sum(l, 'rejected'), ppm: ppm(sum(l, 'rejected'), sum(l, 'received')) }; });
  const recentAll = rows.filter((r) => recentSet.has(r.month));
  const count = (s) => suppliers.filter((x) => x.status === s).length;
  return { months, suppliers, monthly, target, window,
    total: { received: sum(rows, 'received'), rejected: sum(rows, 'rejected'), ppm: ppm(sum(rows, 'rejected'), sum(rows, 'received')), recentPpm: ppm(sum(recentAll, 'rejected'), sum(recentAll, 'received')) },
    defects: defectsOf(rows), alarm: count('alarm'), watch: count('watch'), ok: count('ok') };
}
