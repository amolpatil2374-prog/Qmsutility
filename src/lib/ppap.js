// PPAP pack: element checklist, dimensional results with pass/fail, initial process study indices.
// The 18 element names are the commonly used PPAP list; which elements a submission needs is set by
// the customer and the submission level, so the user marks them (no AIAG table is reproduced here).
import { capability } from './capability.js';

export const ELEMENTS = [
  'Design records', 'Authorised engineering change documents', 'Customer engineering approval', 'Design FMEA',
  'Process flow diagram', 'Process FMEA', 'Control plan', 'Measurement system analysis studies', 'Dimensional results',
  'Material and performance test results', 'Initial process studies', 'Qualified laboratory documentation',
  'Appearance approval report', 'Sample production parts', 'Master sample', 'Checking aids',
  'Customer-specific requirements', 'Part submission warrant',
];
export const STATUSES = ['Not started', 'In progress', 'Complete', 'Not applicable'];

const num = (v) => { const t = String(v ?? '').trim().replace(',', '.'); return t === '' ? null : Number(t); };

/** Rows: char no, description, nominal, LSL, USL, then one or more measured values. Header skipped. */
export function parseDimensional(text) {
  const rows = String(text || '').split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split('\t').map((c) => c.trim()));
  if (rows.length && !rows[0].slice(5).some((c) => Number.isFinite(num(c)))) rows.shift();
  const out = [], errors = [];
  rows.forEach((r, i) => {
    const lsl = num(r[3]), usl = num(r[4]);
    const values = r.slice(5).map(num).filter((v) => v !== null);
    if (values.some((v) => !Number.isFinite(v))) return errors.push(`Row ${i + 1}: a measured value is not a number`);
    if (lsl === null && usl === null) return errors.push(`Row ${i + 1}: give a lower or upper limit`);
    if (!values.length) return errors.push(`Row ${i + 1}: no measured values`);
    out.push({ charNo: r[0] || String(i + 1), desc: r[1] || '', nominal: num(r[2]), lsl: Number.isFinite(lsl) ? lsl : null, usl: Number.isFinite(usl) ? usl : null, values });
  });
  return { ok: !errors.length && out.length > 0, errors: errors.slice(0, 5), rows: out };
}

/** Initial process study guidance (AIAG PPAP 4th ed.): Ppk > 1.67 meets acceptance; 1.33–1.67 may be acceptable; < 1.33 does not. */
export function studyVerdict(ppk) {
  if (ppk === null || !Number.isFinite(ppk)) return null;
  return ppk > 1.67 ? 'meets' : ppk >= 1.33 ? 'conditional' : 'fails';
}

export function analyseDimensional(rows, { minValuesForIndex = 25 } = {}) {
  return rows.map((r) => {
    const bad = r.values.filter((v) => (r.usl !== null && v > r.usl) || (r.lsl !== null && v < r.lsl)).length;
    const res = { ...r, n: r.values.length, min: Math.min(...r.values), max: Math.max(...r.values), outOfSpec: bad, result: bad ? 'NOT OK' : 'OK', ppk: null, cpk: null, study: null };
    if (r.values.length >= minValuesForIndex) {
      const c = capability(r.values, { lsl: r.lsl, usl: r.usl });
      if (c.ok) { res.ppk = c.ppk; res.cpk = c.cpk; res.study = studyVerdict(c.ppk); }
    }
    return res;
  });
}

/** Overall readiness: element progress and dimensional result. */
export function readiness(elements, dims) {
  const req = elements.filter((e) => e.required && e.status !== 'Not applicable');
  const done = req.filter((e) => e.status === 'Complete').length;
  const ng = dims.filter((d) => d.result !== 'OK').length;
  const weak = dims.filter((d) => d.study === 'fails').length;
  return { required: req.length, complete: done, open: req.length - done, dimsNg: ng, studiesFailing: weak, ready: req.length > 0 && done === req.length && ng === 0 && weak === 0 };
}
