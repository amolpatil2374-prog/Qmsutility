import { rmSync, mkdirSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { walk, htmlPages } from './lib.mjs';
import { header, footer, ctaBand, icons, SITE } from '../src/partials.mjs';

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
    let html = readFileSync(src, 'utf8').replace('<!--HEADER-->', nav).replace('<!--FOOTER-->', footer).replace('<!--CTA-->', ctaBand);
    html = html.replace(/<!--ICON:(\w+)-->/g, (_, k) => { if (!icons[k]) throw new Error(`unknown icon ${k} in ${src}`); return icons[k]; });
    writeFileSync(out, html);
  } else {
    cpSync(src, out);
  }
}

const today = new Date().toISOString().slice(0, 10);
const urls = htmlPages().filter((p) => !p.urlPath.startsWith('/404'))
  .map((p) => `  <url><loc>${SITE}${p.urlPath}</loc><lastmod>${today}</lastmod></url>`).sort();
writeFileSync('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
writeFileSync('dist/robots.txt', `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
console.log(`build: ${urls.length} pages`);
