// Multi-part SPC dashboard: one pasted table, many characteristics, each charted and checked.
// Limits come from spc.js (NIST/SEMATECH 6.3.2.1); run rules from spc.js (Western Electric, NIST 6.3.2);
// capability from capability.js.
import { xbarR, individuals, runRules } from './spc.js';
import { capability } from './capability.js';

const num = (v) => { const t = String(v ?? '').trim().replace(',', '.'); return t === '' ? null : Number(t); };

/**
 * Parse long-format rows: Part, Characteristic, Subgroup (or date / time), Value, [LSL], [USL].
 * A header row is detected and skipped. Rows keep their pasted order within each characteristic.
 */
export function parseLong(text) {
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim());
  const rows = lines.map((l) => (l.includes('\t') ? l.split('\t') : l.split(/\s*[,;]\s*/)).map((c) => c.trim()));
  if (rows.length && !Number.isFinite(num(rows[0][3]))) rows.shift();
  const groups = new Map(), errors = [];
  rows.forEach((r, i) => {
    const v = num(r[3]);
    if (!r[1] || !Number.isFinite(v)) { if (errors.length < 3) errors.push(`Row ${i + 1}: needs a characteristic and a numeric value in column 4`); return; }
    const key = `${r[0]}\u0000${r[1]}`;
    if (!groups.has(key)) groups.set(key, { part: r[0], name: r[1], lsl: null, usl: null, order: [], subgroups: new Map() });
    const g = groups.get(key);
    const lsl = num(r[4]), usl = num(r[5]);
    if (Number.isFinite(lsl)) g.lsl = lsl;
    if (Number.isFinite(usl)) g.usl = usl;
    const sg = r[2] || String(g.order.length + 1);
    if (!g.subgroups.has(sg)) { g.subgroups.set(sg, []); g.order.push(sg); }
    g.subgroups.get(sg).push(v);
  });
  const chars = [...groups.values()].map((g) => ({ part: g.part, name: g.name, lsl: g.lsl, usl: g.usl, labels: g.order, subgroups: g.order.map((k) => g.subgroups.get(k)) }));
  return { ok: chars.length > 0 && !errors.length, errors: chars.length ? errors : ['Paste rows of part, characteristic, subgroup or date, value (and optionally LSL, USL)'], chars };
}

/** Status of one characteristic: 'alarm' (signal in the last `recent` points or a point out of spec), 'watch' (earlier signal or low Cpk), 'ok'. */
export function analyseChar(ch, { recent = 5, minCpk = 1.33 } = {}) {
  const sizes = new Set(ch.subgroups.map((g) => g.length));
  const n = sizes.size === 1 ? [...sizes][0] : null;
  let chart, kind, points, note = '';
  if (n && n >= 2 && n <= 10 && ch.subgroups.length >= 2) {
    chart = xbarR(ch.subgroups); kind = 'X̄-R'; points = chart.ok ? chart.xbar : [];
  } else {
    const vals = ch.subgroups.flat();
    if (n !== 1 && n !== null) note = 'Subgroups larger than 10: plotted as individuals.';
    if (n === null) note = 'Subgroup sizes differ: plotted as individuals in pasted order.';
    chart = individuals(vals); kind = 'I-MR'; points = vals;
  }
  if (!chart.ok) return { ...ch, ok: false, error: chart.errors.join('. '), kind };
  const flags = runRules(points, chart.x.center, chart.x.ucl, chart.x.lcl);
  const spread = kind === 'X̄-R' ? chart.ranges : chart.mr;
  const rFlags = spread.map((v) => v > chart.r.ucl);
  const all = ch.subgroups.flat();
  const outOfSpec = all.filter((v) => (ch.usl !== null && v > ch.usl) || (ch.lsl !== null && v < ch.lsl)).length;
  let cap = null;
  if (ch.lsl !== null || ch.usl !== null) {
    const c = kind === 'X̄-R' ? capability(all, { lsl: ch.lsl, usl: ch.usl, subgroups: ch.subgroups }) : capability(all, { lsl: ch.lsl, usl: ch.usl });
    if (c.ok) cap = { cpk: c.cpk, ppk: c.ppk, cp: c.cp };
  }
  const signalAt = flags.map((f, i) => f.length > 0 || (kind === 'X̄-R' ? rFlags[i] : rFlags[i - 1])).map(Boolean);
  const lastSignal = signalAt.lastIndexOf(true);
  const recentSignal = lastSignal >= 0 && lastSignal >= points.length - recent;
  const reasons = [...new Set(flags.flat())];
  if (rFlags.some(Boolean)) reasons.push(kind === 'X̄-R' ? 'Range above its limit' : 'Moving range above its limit');
  if (outOfSpec) reasons.push(`${outOfSpec} value(s) out of specification`);
  if (cap && cap.cpk !== null && cap.cpk < minCpk) reasons.push(`Cpk ${cap.cpk.toFixed(2)} below ${minCpk}`);
  const status = recentSignal || outOfSpec ? 'alarm' : lastSignal >= 0 || (cap && cap.cpk !== null && cap.cpk < minCpk) ? 'watch' : 'ok';
  return { ...ch, ok: true, kind, n: kind === 'X̄-R' ? n : 1, chart, points, flags, rFlags, signalAt, outOfSpec, cap, status, reasons, note, last: points.at(-1) };
}

export function dashboard(chars, opts = {}) {
  const items = chars.map((c) => analyseChar(c, opts));
  const order = { alarm: 0, watch: 1, ok: 2 };
  const ranked = [...items].sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3));
  const count = (s) => items.filter((i) => i.status === s).length;
  return { items, ranked, alarm: count('alarm'), watch: count('watch'), ok: count('ok'), failed: items.filter((i) => !i.ok).length };
}
