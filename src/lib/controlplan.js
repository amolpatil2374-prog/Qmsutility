// Control plan builder: columns, checks and import from a saved FMEA.
// Column set follows the contents that IATF 16949:2016 Annex A asks a control plan to cover;
// wording is our own, not copied from any customer or AIAG form.

export const PHASES = ['Prototype', 'Pre-launch', 'Safe launch', 'Production'];

export const META = [
  ['planNo', 'Control plan number'], ['phase', 'Phase'], ['partNo', 'Part number / revision'], ['partName', 'Part name / description'],
  ['org', 'Organisation / plant'], ['customer', 'Customer'], ['contact', 'Key contact / phone'], ['team', 'Core team'],
  ['origDate', 'Date (original)'], ['revDate', 'Date (revision)'],
];

export const COLUMNS = [
  ['opNo', 'Process / op no.', 8], ['process', 'Process name / operation', 20], ['machine', 'Machine, jig, tools', 16],
  ['charNo', 'Char. no.', 6], ['product', 'Product characteristic', 20], ['processChar', 'Process characteristic', 18],
  ['special', 'Special char. class', 8], ['spec', 'Specification / tolerance', 16], ['technique', 'Evaluation / measurement technique', 18],
  ['size', 'Sample size', 8], ['freq', 'Sample frequency', 12], ['method', 'Control method', 18], ['reaction', 'Reaction plan', 22],
];
export const KEYS = COLUMNS.map(([k]) => k);

const t = (v) => String(v ?? '').trim();
export const emptyRow = () => Object.fromEntries(KEYS.map((k) => [k, '']));
export const cleanRow = (r) => Object.fromEntries(KEYS.map((k) => [k, t(r && r[k]).slice(0, 400)]));

/**
 * Check a control plan. Returns { issues: [{ row, field, level: 'error'|'warn', text }], counts }.
 * Rules (see the tool page):
 *  1. A line names a product or a process characteristic.
 *  2. A line says how it is checked (technique) and how often (size and frequency), unless the control is error-proofing.
 *  3. A line has a control method and a reaction plan.
 *  4. A special characteristic (any class entered) needs all of the above, and a tolerance.
 *  5. A line imported from FMEA with severity 9-10 and no special class is flagged for review.
 */
export function checkPlan(rows) {
  const issues = [];
  const add = (row, field, level, text) => issues.push({ row, field, level, text });
  rows.forEach((raw, i) => {
    const r = cleanRow(raw);
    if (KEYS.every((k) => !r[k])) return;
    const special = !!r.special;
    const poka = /error.?proof|poka.?yoke|mistake.?proof/i.test(r.method);
    if (!r.product && !r.processChar) add(i, 'product', 'error', 'Name the product or process characteristic.');
    if (!r.technique) add(i, 'technique', special ? 'error' : 'warn', 'Say how it is measured or evaluated.');
    if (!poka && (!r.size || !r.freq)) add(i, !r.size ? 'size' : 'freq', special ? 'error' : 'warn', 'Give the sample size and frequency.');
    if (!r.method) add(i, 'method', special ? 'error' : 'warn', 'Give the control method (e.g. X̄-R chart, check sheet, error-proofing).');
    if (!r.reaction) add(i, 'reaction', special ? 'error' : 'warn', 'Give the reaction plan: contain suspect product, correct, record.');
    if (special && !r.spec) add(i, 'spec', 'error', 'A special characteristic needs its specification or tolerance.');
    const sev = /\bS\s*(\d{1,2})\b/.exec(raw && raw.note ? raw.note : '');
    if (!special && sev && +sev[1] >= 9) add(i, 'special', 'warn', `FMEA severity ${sev[1]}: decide whether this is a special characteristic.`);
  });
  const lines = rows.filter((r) => KEYS.some((k) => t(r && r[k]))).length;
  return { issues, counts: { lines, errors: issues.filter((x) => x.level === 'error').length, warnings: issues.filter((x) => x.level === 'warn').length, special: rows.filter((r) => t(r && r.special)).length } };
}

/** Lines from a saved FMEA (workspace entry inputs.rows: { step, mode, effect, s, cause, prevention, o, detection, d, ... }). */
export function fromFmea(fmeaRows, { apOf = null } = {}) {
  return (fmeaRows || []).filter((f) => t(f.step) || t(f.mode)).map((f, i) => {
    const s = +f.s, o = +f.o, d = +f.d;
    const ap = apOf && s && o && d ? apOf(s, o, d) : null;
    return {
      ...emptyRow(),
      opNo: String((i + 1) * 10), process: t(f.step), product: t(f.mode).replace(/^(no|wrong|missing|incorrect|over|under)\s+/i, ''), processChar: t(f.cause),
      technique: t(f.detection), method: [t(f.prevention), t(f.detection)].filter(Boolean).join('; '),
      note: `From FMEA: S${s || '?'} O${o || '?'} D${d || '?'}${ap ? `, risk focus ${ap}` : ''}`,
    };
  });
}
