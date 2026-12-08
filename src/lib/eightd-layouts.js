// Customer layouts for the 8D report (Pro): which disciplines appear, the customer's own headings,
// extra header fields the customer asks for (supplier code, customer 8D number...), and the document title.
// Presets are generic structures, not copies of any customer's form.
import { DISCIPLINES, progress } from './eightd.js';

export const SECTION_IDS = ['meta', ...DISCIPLINES.map((d) => d.id)];
export const DEFAULT_LABELS = { meta: 'Report details', ...Object.fromEntries(DISCIPLINES.map((d) => [d.id, d.title])) };

const only = (ids) => (id) => id === 'meta' || ids.includes(id);
export const PRESETS = {
  full: { name: 'Full 8D (D0 to D8)', docTitle: '8D report', include: () => true },
  classic: { name: 'Classic 8D (D1 to D8)', docTitle: '8D report', include: (id) => id !== 'd0' },
  initial: { name: 'Initial response (D1 to D3)', docTitle: 'Initial problem response', include: only(['d1', 'd2', 'd3']) },
  interim: { name: 'Interim report (D1 to D5)', docTitle: '8D interim report', include: only(['d1', 'd2', 'd3', 'd4', 'd5']) },
};

export function makeLayout(preset = 'full') {
  const p = PRESETS[preset] || PRESETS.full;
  return { v: 1, preset, name: p.name, customer: '', docTitle: p.docTitle, fields: [],
    sections: SECTION_IDS.map((id) => ({ id, label: DEFAULT_LABELS[id], include: p.include(id) })) };
}

const str = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Clean a stored or imported layout: known sections only, in D order, report details always included. */
export function normalizeLayout(x) {
  const base = makeLayout(x && PRESETS[x.preset] ? x.preset : 'full');
  if (!x || typeof x !== 'object') return base;
  const given = new Map((Array.isArray(x.sections) ? x.sections : []).filter((s) => s && SECTION_IDS.includes(s.id)).map((s) => [s.id, s]));
  return {
    v: 1, preset: base.preset,
    name: str(x.name, 60) || base.name,
    customer: str(x.customer, 60),
    docTitle: str(x.docTitle, 80) || base.docTitle,
    fields: [...new Set((Array.isArray(x.fields) ? x.fields : []).map((f) => str(f, 40)).filter(Boolean))].slice(0, 12),
    sections: base.sections.map((s) => {
      const g = given.get(s.id);
      return { id: s.id, label: str(g?.label, 80) || s.label, include: s.id === 'meta' ? true : g ? g.include !== false : s.include };
    }),
  };
}

export const isDefaultLayout = (l) => JSON.stringify(normalizeLayout(l)) === JSON.stringify(makeLayout('full'));
export const labelOf = (layout, id) => (layout ? layout.sections.find((s) => s.id === id)?.label : null) || DEFAULT_LABELS[id];
export const included = (layout, id) => !layout || id === 'meta' || layout.sections.find((s) => s.id === id)?.include !== false;

/** Progress counted over the disciplines this layout includes. */
export function layoutProgress(report, layout) {
  const p = progress(report);
  const ids = DISCIPLINES.map((d) => d.id).filter((id) => included(layout, id));
  const done = ids.filter((id) => p.steps[id]).length;
  return { steps: p.steps, ids, done, total: ids.length, missing: ids.filter((id) => !p.steps[id]).map((id) => labelOf(layout, id)) };
}
