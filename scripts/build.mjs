import { rmSync, mkdirSync, cpSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { walk, htmlPages } from './lib.mjs';
import { header, footer, ctaBand, icons, SITE } from '../src/partials.mjs';
import { enhance, SITE_NAME } from '../src/seo.mjs';
import { businessBlock } from '../src/lib/business.js';
import { isoDocPages } from './isodocs-pages.mjs';

const pages = [];

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });
cpSync('public', 'dist', { recursive: true });
cpSync('src/lib', 'dist/assets/js/lib', { recursive: true });

function renderPage(raw, urlPath, srcFile, out) {
  const nav = header.replace(`href="${urlPath}">`, `href="${urlPath}" aria-current="page">`);
  let html = raw.replace('<!--HEADER-->', nav).replace('<!--FOOTER-->', footer).replace('<!--CTA-->', ctaBand).replace(/<!--BUSINESS-->/g, businessBlock());
  html = html.replace(/<!--ICON:(\w+)-->/g, (_, k) => { if (!icons[k]) throw new Error(`unknown icon ${k} in ${srcFile}`); return icons[k]; });
  // Target for the "Skip to content" link in the header.
  if (!/<main[^>]*\bid=/.test(html)) html = html.replace(/<main\b/, '<main id="main" tabindex="-1"');
  const page = enhance(html, urlPath, { srcFile });
  pages.push(page);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, page.html);
}

for (const src of walk('src/pages')) {
  const out = join('dist', src.slice('src/pages'.length));
  mkdirSync(dirname(out), { recursive: true });
  if (src.endsWith('.html')) {
    const urlPath = src.slice('src/pages'.length).replace(/\\/g, '/').replace(/index\.html$/, '');
    renderPage(readFileSync(src, 'utf8'), urlPath, src, out);
  } else {
    cpSync(src, out);
  }
}

// Generated pages: the ISO 9001 document drafts library (text in src/lib/isodocs-data*.js).
for (const p of isoDocPages()) {
  const out = join('dist', p.urlPath, 'index.html');
  if (existsSync(out)) throw new Error(`${p.urlPath} exists in src/pages and is also generated`);
  renderPage(p.html, p.urlPath, p.srcFile, out);
}

// Sitemap: indexable pages only, lastmod = last git change of the page source (omitted in a shallow clone).
const indexable = pages.filter((p) => !p.info.noindex).sort((a, b) => a.info.urlPath.localeCompare(b.info.urlPath));
const urls = indexable.map((p) => `  <url><loc>${SITE}${p.info.urlPath}</loc>${p.modified ? `<lastmod>${p.modified}</lastmod>` : ''}</url>`);
writeFileSync('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
writeFileSync('dist/robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);

// llms.txt (llmstxt.org): a plain index of the site for AI assistants and answer engines.
const line = (p) => `- [${p.info.h1}](${SITE}${p.info.urlPath}): ${p.info.description}`;
const group = (f) => indexable.filter(f).map(line).join('\n');
writeFileSync('dist/llms.txt', `# ${SITE_NAME}

> Free quality engineering calculators and guides for manufacturing and supplier quality engineers: OEE, Cp/Cpk, control charts, AQL sampling, PPM and sigma, supplier OTD, 8D reports and Excel comparison. Every tool runs in the browser, shows its formula and a worked example, and cites its source. Nothing a visitor enters is uploaded.

## Tools

${group((p) => p.info.isTool)}

## Guides

${group((p) => p.info.isGuide)}

## Other

${group((p) => !p.info.isTool && !p.info.isGuide && p.info.urlPath !== '/')}
`);
console.log(`build: ${urls.length} indexable pages`);
