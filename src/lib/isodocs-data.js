// The ISO 9001 document drafts library: every document, in library order.
import { DOCS_A } from './isodocs-data-a.js';
import { DOCS_B } from './isodocs-data-b.js';
import { DOCS_C } from './isodocs-data-c.js';
import { DOCS_D } from './isodocs-data-d.js';
import { DOCS_E } from './isodocs-data-e.js';

export const DOCS = [...DOCS_A, ...DOCS_B, ...DOCS_C, ...DOCS_D, ...DOCS_E];
export const GROUPS = ['Manual and policy', 'Planning procedures', 'Support procedures', 'Operation procedures', 'Evaluation and improvement', 'Forms and registers'];
export const docById = (id) => DOCS.find((d) => d.id === id) || null;
export const docBySlug = (slug) => DOCS.find((d) => d.slug === slug) || null;
