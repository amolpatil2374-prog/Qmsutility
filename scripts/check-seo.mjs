import { readFileSync, existsSync } from 'node:fs';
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
  if (/<meta name="robots" content="[^"]*noindex/.test(h)) continue;
  // Social card and structured data (added by src/seo.mjs at build time).
  const og = (h.match(/<meta property="og:image" content="([^"]*)"/) || [])[1];
  if (!og) errors.push(`${urlPath}: missing og:image`);
  else if (!existsSync('dist' + og.slice(SITE.length))) errors.push(`${urlPath}: og:image ${og} not found in dist`);
  for (const p of ['og:title', 'og:description', 'og:url']) if (!h.includes(`property="${p}"`)) errors.push(`${urlPath}: missing ${p}`);
  const types = [];
  for (const [, body] of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try { types.push(JSON.parse(body)['@type']); } catch { errors.push(`${urlPath}: JSON-LD does not parse`); }
  }
  if (urlPath !== '/' && !types.includes('BreadcrumbList')) errors.push(`${urlPath}: missing BreadcrumbList JSON-LD`);
  if (h.includes('data-tool=') && !types.includes('WebApplication')) errors.push(`${urlPath}: tool page missing WebApplication JSON-LD`);
  if (urlPath.startsWith('/guides/') && urlPath !== '/guides/' && !types.includes('Article')) errors.push(`${urlPath}: guide missing Article JSON-LD`);
}
fail(errors, 'check:seo');
