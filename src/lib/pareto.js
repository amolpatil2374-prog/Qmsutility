// Pareto analysis: total a measure by category, sort largest first, add percent and cumulative
// percent, and mark the "vital few" (the categories needed to reach the cut-off, 80% by default).
// Method: ASQ, "What is a Pareto chart?" https://asq.org/quality-resources/pareto
// Worked example in tests: Oregon State University Extension EM 8771 (Leavengood and Reeb, 2002).

const num = (s) => { const t = String(s).trim().replace(/,/g, ''); return t !== '' && Number.isFinite(+t) ? +t : null; };

// Accepts pasted text in either form:
//   "category <tab|,|;> count" per line (counts are added up per category), or
//   one category per line (each line counts once, like a defect log).
export function parseInput(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const rows = lines.map((l) => {
    if (/[\t;]/.test(l)) {
      const parts = l.split(/[\t;]/).map((p) => p.trim()).filter((p, i, all) => p !== '' || i < all.length - 1);
      const n = parts.length > 1 ? num(parts[parts.length - 1]) : null;
      return { name: (n === null ? parts.join(' ') : parts.slice(0, -1).join(' ')).trim(), value: n };
    }
    // "name, 1,200": the count may use thousands separators, and the name may contain commas.
    const m = l.match(/^(.*?),\s*(-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?)\s*$/);
    return m ? { name: m[1].trim(), value: num(m[2]) } : { name: l, value: null };
  });
  const numeric = rows.filter((r) => r.value !== null).length;
  const mode = numeric >= Math.max(1, rows.length / 2) ? 'counts' : 'list';
  const items = new Map(), skipped = [];
  rows.forEach((r, i) => {
    if (!r.name) return;
    if (mode === 'counts') {
      if (r.value === null) { if (i === 0) return; skipped.push(r.name); return; } // header row or stray text
      if (r.value < 0) { skipped.push(`${r.name} (negative)`); return; }
      items.set(r.name, (items.get(r.name) || 0) + r.value);
    } else items.set(r.name, (items.get(r.name) || 0) + 1);
  });
  return { mode, items: [...items].map(([name, value]) => ({ name, value })), skipped };
}

export function pareto(items, { cutoff = 0.8, otherBelow = 0 } = {}) {
  const errors = [];
  const clean = (items || []).filter((x) => x && x.name && Number.isFinite(x.value) && x.value > 0);
  if (!clean.length) errors.push('Enter at least one category with a count above 0');
  if (!(cutoff > 0 && cutoff <= 1)) errors.push('The cut-off must be between 0 and 100%');
  if (errors.length) return { ok: false, errors };
  let sorted = [...clean].sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  const total = sorted.reduce((s, x) => s + x.value, 0);
  // Optionally fold small categories into "Other", which always goes last (ASQ step 7).
  if (otherBelow > 0) {
    const small = sorted.filter((x) => x.value / total < otherBelow);
    if (small.length > 1) sorted = [...sorted.filter((x) => x.value / total >= otherBelow), { name: 'Other', value: small.reduce((s, x) => s + x.value, 0), other: true, members: small.length }];
  }
  let cum = 0, reached = false;
  const rows = sorted.map((x, i) => {
    cum += x.value;
    const share = x.value / total, cumShare = cum / total;
    const vital = !reached && !x.other; // up to and including the category that reaches the cut-off
    if (cumShare >= cutoff - 1e-12) reached = true;
    return { rank: i + 1, name: x.name, value: x.value, share, cum, cumShare, vital, other: !!x.other, members: x.members };
  });
  const vital = rows.filter((r) => r.vital);
  return { ok: true, total, rows, cutoff, vitalCount: vital.length, vitalShare: vital.length ? vital[vital.length - 1].cumShare : 0, categories: rows.length };
}
