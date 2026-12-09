import { rmSync, mkdirSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { walk, htmlPages } from './lib.mjs';
import { header, footer, ctaBand, icons, SITE } from '../src/partials.mjs';
import { enhance, SITE_NAME } from '../src/seo.mjs';
import { businessBlock } from '../src/lib/business.js';

const pages = [];

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });
cpSync('public', 'dist', { recursive: true });
cpSync('src/lib', 'dist/assets/js/lib', { recursive: true });

for (const src of walk('src/pages')) {
  const out = join('dist', src.slice('src/pages'.length));
  mkdirSync(dirname(out), { recursive: true });
  if (src.endsWith('.html')) {
    const urlPath = src.slice('src/pages'.length).replace(/\\/g, '/').replace(/index\.html$/, '');
    const nav = header.replace(`href="${urlPath}">`, `href="${urlPath}" aria-current="page">`);
    let html = readFileSync(src, 'utf8').replace('<!--HEADER-->', nav).replace('<!--FOOTER-->', footer).replace('<!--CTA-->', ctaBand).replace(/<!--BUSINESS-->/g, businessBlock());
    html = html.replace(/<!--ICON:(\w+)-->/g, (_, k) => { if (!icons[k]) throw new Error(`unknown icon ${k} in ${src}`); return icons[k]; });
    const page = enhance(html, urlPath, { srcFile: src });
    pages.push(page);
    writeFileSync(out, page.html);
  } else {
    cpSync(src, out);
  }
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
