// Checks the built blog (blog/dist): titles, meta, one H1, canonical, JSON-LD, internal links, links to
// qmstools pages (against the qmstools build in ./dist), sitemap coverage, and legacy URL coverage.
// Run after `npm run build` (qmstools) and `npm run blog:build`.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { htmlPages, fail } from '../../scripts/lib.mjs';
import { ORIGIN, BASE, TOOLS, LEGACY_SLUGS } from '../site.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const TOOLS_DIST = join(ROOT, '..', 'dist');
const errors = [];
if (!existsSync(join(TOOLS_DIST, 'index.html'))) errors.push('qmstools dist/ missing: run `npm run build` first so tool links can be checked');

const sitemap = readFileSync(join(DIST, 'blog/sitemap.xml'), 'utf8');
for (const { file, urlPath } of htmlPages(DIST)) {
  const h = readFileSync(file, 'utf8');
  const is404 = urlPath === '/404.html';
  const title = h.match(/<title>([^<]*)<\/title>/)?.[1].replace(/&amp;/g, '&') ?? '';
  const desc = h.match(/<meta name="description" content="([^"]*)"/)?.[1].replace(/&amp;/g, '&') ?? '';
  if (!title || title.length > 60) errors.push(`${urlPath}: title length ${title.length} (1-60)`);
  if (!desc || desc.length > 155) errors.push(`${urlPath}: meta description length ${desc.length} (1-155)`);
  const h1s = (h.match(/<h1[\s>]/g) || []).length;
  if (h1s !== 1) errors.push(`${urlPath}: ${h1s} <h1> elements`);
  const canonical = h.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
  if (!is404) {
    if (canonical !== ORIGIN + urlPath) errors.push(`${urlPath}: canonical ${canonical} should be ${ORIGIN + urlPath}`);
    if (!sitemap.includes(`<loc>${ORIGIN + urlPath}</loc>`)) errors.push(`${urlPath}: not in sitemap`);
  }
  for (const m of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try { JSON.parse(m[1]); } catch { errors.push(`${urlPath}: JSON-LD does not parse`); }
  }
  if (/href="(tools|zed|app|post):/.test(h)) errors.push(`${urlPath}: unexpanded link shorthand`);
  for (const m of h.matchAll(/href="([^"]+)"/g)) {
    const href = m[1].replace(/&amp;/g, '&');
    if (href.startsWith(BASE)) {
      const p = href.split(/[#?]/)[0];
      const target = p.endsWith('/') ? join(DIST, p, 'index.html') : join(DIST, p);
      if (!existsSync(target)) errors.push(`${urlPath}: broken blog link ${p}`);
    } else if (href.startsWith(TOOLS)) {
      const p = new URL(href).pathname;
      const target = p.endsWith('/') ? join(TOOLS_DIST, p, 'index.html') : join(TOOLS_DIST, p);
      if (existsSync(join(TOOLS_DIST, 'index.html')) && !existsSync(target)) errors.push(`${urlPath}: link to missing qmstools page ${p}`);
    } else if (href.startsWith('/') && href !== '/') {
      errors.push(`${urlPath}: link ${href} points outside /blog/ on www.flow360.tech; use a full URL or check it exists`);
    }
  }
}

const missing = LEGACY_SLUGS.filter((s) => !existsSync(join(DIST, 'blog', s, 'index.html')));
console.log(`legacy URLs served: ${LEGACY_SLUGS.length - missing.length}/${LEGACY_SLUGS.length}` +
  (missing.length ? ` (not ready for the www.flow360.tech/blog/* route yet; missing: ${missing.join(', ')})` : ' (ready for route)'));
fail(errors, 'blog:check');
