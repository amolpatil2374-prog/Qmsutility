// FMEA risk ranking: RPN (S × O × D) and the AIAG & VDA Action Priority (AP).
// AP table: AIAG & VDA FMEA Handbook (2019), DFMEA/PFMEA Action Priority table. Transcribed
// from the handbook layout and checked cell by cell in tests against an independent copy
// (Relyence AP help page) and the worked examples in Barsalou (2022).

export const S_BANDS = [[9, 10], [7, 8], [4, 6], [2, 3], [1, 1]];
export const O_BANDS = [[8, 10], [6, 7], [4, 5], [2, 3], [1, 1]];
export const D_BANDS = [[7, 10], [5, 6], [2, 4], [1, 1]];

// AP_TABLE[severity band][occurrence band] = AP for detection bands 7-10, 5-6, 2-4, 1.
export const AP_TABLE = [
  ['HHHH', 'HHHH', 'HHHM', 'HMLL', 'LLLL'], // S 9-10
  ['HHHH', 'HHHM', 'HMMM', 'MMLL', 'LLLL'], // S 7-8
  ['HHMM', 'MMML', 'MLLL', 'LLLL', 'LLLL'], // S 4-6
  ['MMLL', 'LLLL', 'LLLL', 'LLLL', 'LLLL'], // S 2-3
  ['LLLL', 'LLLL', 'LLLL', 'LLLL', 'LLLL'], // S 1
];

export const AP_MEANING = {
  H: 'High: identify an action to improve prevention and/or detection, or justify why current controls are adequate.',
  M: 'Medium: should identify an action, or justify why current controls are adequate.',
  L: 'Low: could identify an action.',
};

export const rating = (v) => {
  const n = typeof v === 'number' ? v : /^\s*\d+\s*$/.test(String(v ?? '')) ? +v : NaN;
  return Number.isInteger(n) && n >= 1 && n <= 10 ? n : null;
};
const band = (bands, v) => bands.findIndex(([lo, hi]) => v >= lo && v <= hi);

export function actionPriority(s, o, d) {
  const S = rating(s), O = rating(o), D = rating(d);
  if (S === null || O === null || D === null) return null;
  return AP_TABLE[band(S_BANDS, S)][band(O_BANDS, O)][band(D_BANDS, D)];
}

export function rpn(s, o, d) {
  const S = rating(s), O = rating(o), D = rating(d);
  return S === null || O === null || D === null ? null : S * O * D;
}

const AP_RANK = { H: 3, M: 2, L: 1 };

// rows: [{ s, o, d, ...text }] -> scored rows, sorted by AP, then S, then RPN (highest first),
// plus counts. Rows without all three ratings are kept but unscored.
export function analyse(rows, { rpnThreshold = null } = {}) {
  const scored = rows.map((r, i) => {
    const ap = actionPriority(r.s, r.o, r.d), score = rpn(r.s, r.o, r.d);
    return { ...r, index: i, ap, rpn: score, so: score === null ? null : rating(r.s) * rating(r.o), overThreshold: rpnThreshold !== null && score !== null && score >= rpnThreshold };
  });
  const ranked = [...scored].sort((a, b) => (AP_RANK[b.ap] || 0) - (AP_RANK[a.ap] || 0) || (rating(b.s) || 0) - (rating(a.s) || 0) || (b.rpn || 0) - (a.rpn || 0) || a.index - b.index);
  const done = scored.filter((r) => r.ap);
  const count = (k) => done.filter((r) => r.ap === k).length;
  return {
    rows: scored, ranked,
    total: rows.length, scored: done.length, incomplete: rows.length - done.length,
    H: count('H'), M: count('M'), L: count('L'),
    maxRpn: done.length ? Math.max(...done.map((r) => r.rpn)) : null,
    overThreshold: scored.filter((r) => r.overThreshold).length,
    // A high-severity line with a low RPN: the reason AP replaced RPN thresholds.
    hiddenBySeverity: done.filter((r) => r.ap === 'H' && rpnThreshold !== null && r.rpn < rpnThreshold).length,
  };
}

export const COLUMNS = [
  ['step', 'Item / process step'], ['mode', 'Failure mode'], ['effect', 'Effect of failure'], ['s', 'S'],
  ['cause', 'Cause'], ['prevention', 'Prevention controls'], ['o', 'O'], ['detection', 'Detection controls'], ['d', 'D'],
  ['action', 'Recommended action'], ['owner', 'Owner'], ['due', 'Target date'],
];

// Pasted rows from Excel in COLUMNS order (a header row is skipped).
export function parsePaste(text) {
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim());
  const rows = lines.map((l) => l.split('\t'));
  if (rows.length && rating(rows[0][3]) === null && /sev|^s$/i.test(String(rows[0][3] || '').trim())) rows.shift();
  return rows.map((c) => Object.fromEntries(COLUMNS.map(([k], i) => [k, (c[i] ?? '').trim()])));
}
