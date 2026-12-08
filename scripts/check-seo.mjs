import { readFileSync } from 'node:fs';
import { htmlPages, fail } from './lib.mjs';
import { SITE } from '../src/partials.mjs';
const errors = [];
for (const { file, urlPath } of htmlPages()) {
  const h = readFileSync(file, 'utf8');
  const title = (h.match(/<title>([^<]*)<\/title>/) || [])[1];
  const desc = (h.match(/<meta name="description" content="([^"]*)"/) || [])[1];
  const canon = (h.match(/<link rel="canonical" href="([^"]*)"/) || [])[1];
  const h1s = (h.match(/<h1[\s>]/g) || []).length;
  if (!title) errors.push(`${urlPath}: missing <title>`); else if (title.length > 60) errors.push(`${urlPath}: title ${title.length} chars (max 60)`);
  if (!desc) errors.push(`${urlPath}: missing meta description`); else if (desc.length > 155) errors.push(`${urlPath}: description ${desc.length} chars (max 155)`);
  if (urlPath.startsWith('/404')) continue;
  if (canon !== SITE + urlPath) errors.push(`${urlPath}: canonical is "${canon}", expected "${SITE + urlPath}"`);
  if (h1s !== 1) errors.push(`${urlPath}: ${h1s} <h1> tags (need exactly 1)`);
  if (!/<html lang="en/.test(h)) errors.push(`${urlPath}: missing <html lang>`);
}
fail(errors, 'check:seo');
