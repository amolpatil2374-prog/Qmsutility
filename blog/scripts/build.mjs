// Builds the Flow360 QMS blog into blog/dist/blog/... (served at www.flow360.tech/blog/ by the Worker in
// blog/wrangler.jsonc). Posts are blog/posts/<slug>.html: a front-matter block, then the article HTML.
// Link shorthands in posts: tools:/path/ (qmstools), zed:/path (zedisoqms.com), app:/ (the app), post:<slug>.
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ORIGIN, BASE, SITE_NAME, AUTHOR, TOOLS, ZED, APP, PILLARS, PRODUCTS, utm } from '../site.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'dist');

export function parsePost(file) {
  const src = readFileSync(file, 'utf8');
  const m = src.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) throw new Error(`${file}: missing front matter`);
  const meta = {};
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  meta.slug = file.split('/').pop().replace(/\.html$/, '');
  for (const k of ['title', 'h1', 'description', 'date', 'pillar', 'product', 'summary']) {
    if (!meta[k]) throw new Error(`${file}: front matter needs "${k}"`);
  }
  if (!PILLARS[meta.pillar]) throw new Error(`${file}: unknown pillar ${meta.pillar}`);
  if (!PRODUCTS[meta.product]) throw new Error(`${file}: unknown product ${meta.product}`);
  meta.updated ||= meta.date;
  return { meta, body: m[2] };
}

export function loadPosts() {
  return readdirSync(join(ROOT, 'posts')).filter((f) => f.endsWith('.html')).sort()
    .map((f) => parsePost(join(ROOT, 'posts', f)))
    .sort((a, b) => b.meta.date.localeCompare(a.meta.date) || a.meta.slug.localeCompare(b.meta.slug));
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmtDate = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function expandLinks(html, campaign) {
  return html.replace(/href="(tools|zed|app|post):([^"]*)"/g, (_, kind, path) => {
    if (kind === 'post') return `href="${BASE}${path}/"`;
    const base = { tools: TOOLS, zed: ZED, app: APP }[kind];
    return `href="${esc(utm(base + (path || '/'), campaign))}"`;
  });
}

const CSS = readFileSync(join(ROOT, 'static', 'blog.css'), 'utf8');

function layout({ title, description, canonical, body, jsonld, type = 'website' }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="${type}">
<meta property="og:url" content="${canonical}">
<meta property="og:site_name" content="${SITE_NAME}">
<meta name="twitter:card" content="summary">
<meta name="theme-color" content="#12103a">
<link rel="alternate" type="application/rss+xml" title="${SITE_NAME}" href="${BASE}feed.xml">
<style>${CSS}</style>
${jsonld.map((j) => `<script type="application/ld+json">${JSON.stringify(j)}</script>`).join('\n')}
</head>
<body>
<header class="site-head"><div class="wrap">
  <a class="brand" href="${BASE}">Flow360 <span>Quality Blog</span></a>
  <nav aria-label="Main">
    <a href="${esc(utm(TOOLS + '/', 'nav'))}">Free QMS tools</a>
    <a href="${esc(utm(ZED + '/', 'nav'))}">QMS software</a>
    <a href="${esc(utm(TOOLS + '/iso-consultant/', 'nav'))}">Book a consultant</a>
    <a class="login" href="${esc(utm(APP + '/', 'nav'))}">Log in</a>
  </nav>
</div></header>
${body}
<footer class="site-foot"><div class="wrap">
  <p><strong>Flow360</strong> writes practical guides for quality engineers, ISO coordinators and lab managers.</p>
  <p><a href="/">flow360.tech</a> · <a href="${esc(utm(TOOLS + '/', 'footer'))}">Free calculators and templates</a> · <a href="${esc(utm(ZED + '/', 'footer'))}">ZedISOQMS software</a> · <a href="${esc(utm(TOOLS + '/iso-consultant/', 'footer'))}">ISO consultation</a> · <a href="${BASE}feed.xml">RSS</a></p>
  <p class="small">Articles explain standards in our own words and cite their sources. They do not reproduce ISO text; buy the standards from ISO or your national standards body.</p>
</div></footer>
</body>
</html>
`;
}

function productBox(meta) {
  const p = PRODUCTS[meta.product];
  return `<aside class="cta product">
  <p class="eyebrow">Software for this job</p>
  <h2>${p.name}</h2>
  <p>${p.text}</p>
  <p><a class="btn" href="${esc(utm(ZED + '/', meta.slug))}">See ${p.name} and book a free demo</a> <a class="btn ghost" href="${esc(utm(APP + '/', meta.slug))}">Existing user? Log in</a></p>
</aside>
<aside class="cta consult">
  <p class="eyebrow">Need a hand?</p>
  <p>Talk the problem through with an ISO consultant online. <a href="${esc(utm(TOOLS + '/iso-consultant/', meta.slug))}">See consultation slots</a>.</p>
</aside>`;
}

function postPage(post, all) {
  const { meta } = post;
  const canonical = `${ORIGIN}${BASE}${meta.slug}/`;
  const pillar = PILLARS[meta.pillar];
  const related = all.filter((p) => p.meta.slug !== meta.slug && p.meta.pillar === meta.pillar)
    .concat(all.filter((p) => p.meta.slug !== meta.slug && p.meta.pillar !== meta.pillar)).slice(0, 3);
  const body = `<main class="wrap article">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Flow360</a> / <a href="${BASE}">Blog</a> / <a href="${BASE}#${meta.pillar}">${pillar.name}</a></nav>
  <article class="prose">
    <h1>${esc(meta.h1)}</h1>
    <p class="byline">By ${AUTHOR} · Published ${fmtDate(meta.date)}${meta.updated !== meta.date ? ` · Updated ${fmtDate(meta.updated)}` : ''}</p>
${expandLinks(post.body, meta.slug)}
${productBox(meta)}
  </article>
  ${related.length ? `<section class="related"><h2>Read next</h2><ul>${related.map((r) => `<li><a href="${BASE}${r.meta.slug}/">${esc(r.meta.h1)}</a><span>${esc(r.meta.summary)}</span></li>`).join('')}</ul></section>` : ''}
</main>`;
  const jsonld = [
    {
      '@context': 'https://schema.org', '@type': 'BlogPosting', headline: meta.h1, description: meta.description,
      datePublished: meta.date, dateModified: meta.updated, mainEntityOfPage: canonical,
      author: { '@type': 'Organization', name: AUTHOR, url: ORIGIN + '/' },
      publisher: { '@type': 'Organization', name: 'Flow360', url: ORIGIN + '/' },
      articleSection: pillar.name,
    },
    {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Flow360', item: ORIGIN + '/' },
        { '@type': 'ListItem', position: 2, name: 'Blog', item: ORIGIN + BASE },
        { '@type': 'ListItem', position: 3, name: meta.h1, item: canonical },
      ],
    },
  ];
  return layout({ title: meta.title, description: meta.description, canonical, body, jsonld, type: 'article' });
}

function indexPage(all) {
  const canonical = ORIGIN + BASE;
  const sections = Object.entries(PILLARS).map(([key, p]) => {
    const posts = all.filter((x) => x.meta.pillar === key);
    if (!posts.length) return '';
    return `<section class="pillar" id="${key}"><h2>${p.name}</h2><p class="muted">${p.blurb}</p><ul class="cards">${posts.map((x) => `<li><a href="${BASE}${x.meta.slug}/"><strong>${esc(x.meta.h1)}</strong><span>${esc(x.meta.summary)}</span></a></li>`).join('')}</ul></section>`;
  }).join('\n');
  const body = `<div class="hero"><div class="wrap">
  <h1>Quality management, explained for people who run it</h1>
  <p>Practical guides on ISO 9001, automotive core tools, NABL lab accreditation and corrective action, with worked examples and cited sources. Each one links to the free calculator or template that does the job.</p>
</div></div>
<main class="wrap">
${sections}
</main>`;
  const jsonld = [{ '@context': 'https://schema.org', '@type': 'Blog', name: SITE_NAME, url: canonical, publisher: { '@type': 'Organization', name: 'Flow360', url: ORIGIN + '/' } }];
  return layout({ title: 'Quality Management Blog: ISO 9001, CAPA, NABL | Flow360', description: 'Practical guides for quality engineers, ISO coordinators and lab managers: ISO 9001, CAPA, audits, core tools and NABL, with worked examples.', canonical, body, jsonld });
}

function notFound() {
  const body = `<main class="wrap article"><article class="prose"><h1>Page not found</h1><p>That article does not exist or has moved. <a href="${BASE}">See all articles</a>.</p></article></main>`;
  return layout({ title: 'Page not found | Flow360 Quality Blog', description: 'This page does not exist.', canonical: ORIGIN + BASE, body, jsonld: [] })
    .replace('<meta name="description"', '<meta name="robots" content="noindex">\n<meta name="description"');
}

function sitemap(all) {
  const urls = [{ loc: ORIGIN + BASE, lastmod: all.map((p) => p.meta.updated).sort().pop() }]
    .concat(all.map((p) => ({ loc: `${ORIGIN}${BASE}${p.meta.slug}/`, lastmod: p.meta.updated })));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${u.loc}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
}

function feed(all) {
  const items = all.map((p) => `  <item><title>${esc(p.meta.h1)}</title><link>${ORIGIN}${BASE}${p.meta.slug}/</link><guid>${ORIGIN}${BASE}${p.meta.slug}/</guid><pubDate>${new Date(p.meta.date + 'T00:00:00Z').toUTCString()}</pubDate><description>${esc(p.meta.description)}</description></item>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>${SITE_NAME}</title><link>${ORIGIN}${BASE}</link><description>Practical quality management guides.</description>\n${items}\n</channel></rss>\n`;
}

function write(rel, content) {
  const p = join(OUT, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  rmSync(OUT, { recursive: true, force: true });
  const all = loadPosts();
  for (const post of all) write(`blog/${post.meta.slug}/index.html`, postPage(post, all));
  write('blog/index.html', indexPage(all));
  write('blog/sitemap.xml', sitemap(all));
  write('blog/feed.xml', feed(all));
  write('404.html', notFound());
  cpSync(join(ROOT, 'static', '_headers'), join(OUT, '_headers'));
  console.log(`blog build: ${all.length} post(s) -> blog/dist/blog/`);
}
