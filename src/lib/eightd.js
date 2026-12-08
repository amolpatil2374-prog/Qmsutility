// 8D (eight disciplines) problem-solving report: structure, completeness check and Excel layout.
// Discipline structure: ASQ, "What is 8D?" https://asq.org/quality-resources/eight-disciplines-8d
// and https://en.wikipedia.org/wiki/Eight_disciplines_problem_solving (Ford TOPS, 1987).

export const DISCIPLINES = [
  { id: 'd0', title: 'D0 Plan and emergency response' },
  { id: 'd1', title: 'D1 Establish the team' },
  { id: 'd2', title: 'D2 Describe the problem' },
  { id: 'd3', title: 'D3 Interim containment' },
  { id: 'd4', title: 'D4 Root cause and escape point' },
  { id: 'd5', title: 'D5 Choose and verify permanent corrective actions' },
  { id: 'd6', title: 'D6 Implement and validate corrective actions' },
  { id: 'd7', title: 'D7 Prevent recurrence' },
  { id: 'd8', title: 'D8 Recognise the team and close' },
];

export const META_FIELDS = [
  ['reportNo', '8D number'], ['title', 'Problem title'], ['customer', 'Customer or source'], ['complaintRef', 'Complaint reference'],
  ['partNo', 'Part number'], ['partName', 'Part name'], ['dateOpened', 'Date opened'], ['champion', 'Champion'], ['status', 'Status'],
];
export const W2H = [
  ['what', 'What is the problem?'], ['where', 'Where was it found?'], ['when', 'When was it found or did it start?'],
  ['who', 'Who found it?'], ['why', 'Why is it a problem?'], ['how', 'How was it detected?'], ['howMany', 'How many are affected?'],
];
export const SYSTEM_DOCS = ['PFMEA', 'Control plan', 'Work instruction', 'Drawing or specification', 'Operator training', 'Lessons learned', 'Similar parts and processes'];

export const TABLES = {
  team: { label: 'Team', cols: [['name', 'Name'], ['role', 'Role in team'], ['dept', 'Department'], ['contact', 'Contact']] },
  containment: { label: 'Containment actions', cols: [['action', 'Action'], ['owner', 'Owner'], ['due', 'Due'], ['result', 'Result / quantity checked'], ['status', 'Status']] },
  actions: { label: 'Permanent corrective actions', cols: [['action', 'Action'], ['cause', 'Root cause addressed'], ['owner', 'Owner'], ['due', 'Target date'], ['done', 'Done date'], ['verification', 'Verification of effectiveness']] },
};

export function emptyReport() {
  return {
    meta: Object.fromEntries(META_FIELDS.map(([k]) => [k, ''])),
    d0: { emergency: '', need: '' },
    team: [{ name: '', role: 'Champion', dept: '', contact: '' }, { name: '', role: 'Team leader', dept: '', contact: '' }],
    d2: { ...Object.fromEntries(W2H.map(([k]) => [k, ''])), statement: '' },
    containment: [{ action: '', owner: '', due: '', result: '', status: '' }],
    d3: { verification: '' },
    d4: { occurrence: '', escape: '', whys: ['', '', '', '', ''], verification: '' },
    actions: [{ action: '', cause: '', owner: '', due: '', done: '', verification: '' }],
    d5: { verification: '' },
    d6: { validation: '', containmentRemoved: '' },
    d7: { actions: '', docs: [] },
    d8: { recognition: '', closedDate: '', approvedBy: '' },
    custom: {}, // values for a customer layout's extra header fields, keyed by field label
  };
}

const filled = (v) => typeof v === 'string' ? v.trim() !== '' : Array.isArray(v) ? v.length > 0 : !!v;
const rowsFilled = (rows, key) => (rows || []).filter((r) => filled(r[key]));

// A discipline is complete when the fields an auditor would look for first are filled.
export function progress(r) {
  const s = {
    d0: filled(r.d0.emergency) || filled(r.d0.need),
    d1: rowsFilled(r.team, 'name').length >= 2,
    d2: filled(r.d2.statement) && W2H.filter(([k]) => filled(r.d2[k])).length >= 4,
    d3: rowsFilled(r.containment, 'action').length > 0,
    d4: filled(r.d4.occurrence) && filled(r.d4.escape),
    d5: rowsFilled(r.actions, 'action').length > 0 && filled(r.d5.verification),
    d6: rowsFilled(r.actions, 'action').length > 0 && rowsFilled(r.actions, 'action').every((a) => filled(a.done)) && filled(r.d6.validation),
    d7: filled(r.d7.actions) || r.d7.docs.length > 0,
    d8: filled(r.d8.closedDate) && filled(r.d8.approvedBy),
  };
  const done = Object.values(s).filter(Boolean).length;
  return { steps: s, done, total: DISCIPLINES.length, missing: DISCIPLINES.filter((d) => !s[d.id]).map((d) => d.title) };
}

// Merge stored data into a fresh report so old drafts keep working when fields are added.
export function normalizeReport(data) {
  const base = emptyReport();
  if (!data || typeof data !== 'object') return base;
  for (const k of Object.keys(base)) {
    if (k === 'custom') {
      if (data.custom && typeof data.custom === 'object') for (const [f, v] of Object.entries(data.custom).slice(0, 24)) base.custom[String(f).slice(0, 40)] = String(v ?? '').slice(0, 500);
      continue;
    }
    if (Array.isArray(base[k])) {
      if (Array.isArray(data[k])) base[k] = data[k].filter((x) => x && typeof x === 'object').map((x) => Object.fromEntries(Object.keys(base[k][0]).map((f) => [f, String(x[f] ?? '')])));
    } else if (data[k] && typeof data[k] === 'object') {
      for (const f of Object.keys(base[k])) {
        const v = data[k][f];
        if (Array.isArray(base[k][f])) { if (Array.isArray(v)) base[k][f] = v.map(String); }
        else if (v !== undefined && v !== null) base[k][f] = String(v);
      }
    }
  }
  while (base.d4.whys.length < 5) base.d4.whys.push('');
  return base;
}

// Section heading and inclusion under an optional customer layout (see eightd-layouts.js).
export const sectionLabel = (layout, id, fallback) => (layout && layout.sections?.find((x) => x.id === id)?.label) || fallback;
export const sectionIncluded = (layout, id) => !layout || id === 'meta' || layout.sections?.find((x) => x.id === id)?.include !== false;
export const customFields = (r, layout) => (layout?.fields || []).map((f) => [f, r.custom?.[f] ?? '']);

// Rows and per-cell style ids for writeXlsx (0 normal, 1 header, 2 wrapped, 3 section title).
// With a layout: the layout's title, extra header fields, headings and included disciplines only.
export function toSheetRows(r, layout = null) {
  const rows = [], styles = [];
  const push = (cells, style) => { rows.push(cells); styles.push(cells.map(() => style)); };
  const blank = () => push([], 0);
  const kv = (label, value) => { rows.push([label, value]); styles.push([1, 2]); };
  const table = (def, list) => {
    push(def.cols.map(([, l]) => l), 1);
    const data = list.filter((x) => def.cols.some(([k]) => filled(x[k])));
    if (!data.length) push(['(none recorded)'], 2);
    for (const x of data) push(def.cols.map(([k]) => x[k]), 2);
  };
  const ids = DISCIPLINES.map((d) => d.id).filter((id) => sectionIncluded(layout, id));
  push([layout?.docTitle || '8D problem-solving report'], 3);
  if (layout?.customer) kv('Customer layout', layout.customer);
  for (const [k, l] of META_FIELDS) kv(l, r.meta[k]);
  for (const [f, v] of customFields(r, layout)) kv(f, v);
  const p = progress(r);
  kv('Completed disciplines', `${ids.filter((id) => p.steps[id]).length} of ${ids.length}`);
  const body = {
    d0: () => { kv('Emergency response actions', r.d0.emergency); kv('Why an 8D is needed', r.d0.need); },
    d1: () => table(TABLES.team, r.team),
    d2: () => { for (const [k, l] of W2H) kv(l, r.d2[k]); kv('Problem statement', r.d2.statement); },
    d3: () => { table(TABLES.containment, r.containment); kv('How containment was verified', r.d3.verification); },
    d4: () => { kv('Root cause: why it occurred', r.d4.occurrence); kv('Escape point: why it was not detected', r.d4.escape);
      r.d4.whys.forEach((w, i) => { if (filled(w)) kv(`Why ${i + 1}`, w); }); kv('How the root cause was verified', r.d4.verification); },
    d5: () => { table(TABLES.actions, r.actions); kv('How the actions were verified before full use', r.d5.verification); },
    d6: () => { kv('Validation results', r.d6.validation); kv('Containment removed on', r.d6.containmentRemoved); },
    d7: () => { kv('Systemic actions', r.d7.actions); kv('Documents updated', r.d7.docs.join(', ')); },
    d8: () => { kv('Team recognition', r.d8.recognition); kv('Closed on', r.d8.closedDate); kv('Approved by', r.d8.approvedBy); },
  };
  for (const d of DISCIPLINES) {
    if (!ids.includes(d.id)) continue;
    blank(); push([sectionLabel(layout, d.id, d.title)], 3); body[d.id]();
  }
  return { rows, styles, widths: [34, 48, 22, 14, 14, 40] };
}
