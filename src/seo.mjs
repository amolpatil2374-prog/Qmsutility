// Shared <head> and structured data, added to every page at build time.
// Pages keep their own <title>, description, canonical and main JSON-LD;
// this fills in what every page needs so new pages get it automatically.
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { SITE } from './partials.mjs';

export const SITE_NAME = 'QMS Tools by Flow360';
const ORG = { '@type': 'Organization', name: 'Flow360', url: 'https://www.flow360.tech/' };
const PUBLISHER = { ...ORG, logo: { '@type': 'ImageObject', url: `${SITE}/icon-512.png`, width: 512, height: 512 } };

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&rsquo;/g, "'").replace(/&nbsp;/g, ' ');
const text = (s) => decode(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;

/** Slug used for the per-page social card: /guides/oee/ -> guides-oee, / -> home */
export const ogSlug = (urlPath) => urlPath.replace(/^\/|\/$/g, '').replace(/\//g, '-') || 'home';

let shallow;
/** Date a source file last changed in git, or null in a shallow/no-git checkout. */
export function lastModified(file) {
  try {
    if (shallow === undefined) shallow = execFileSync('git', ['rev-parse', '--is-shallow-repository'], { encoding: 'utf8' }).trim() === 'true';
    if (shallow) return null;
    const d = execFileSync('git', ['log', '-1', '--format=%cI', '--', file], { encoding: 'utf8' }).trim();
    return d ? d.slice(0, 10) : null;
  } catch { return null; }
}

export function pageInfo(html, urlPath) {
  const get = (re) => (html.match(re) || [])[1];
  return {
    urlPath,
    title: decode(get(/<title>([^<]*)<\/title>/) || ''),
    description: decode(get(/<meta name="description" content="([^"]*)"/) || ''),
    h1: text(get(/<h1[^>]*>([\s\S]*?)<\/h1>/) || ''),
    noindex: /<meta name="robots" content="[^"]*noindex/.test(html),
    isTool: html.includes('data-tool='),
    isGuide: urlPath.startsWith('/guides/') && urlPath !== '/guides/',
  };
}

/** Question/answer pairs from a visible <h2 id="faq"> section: each <h3> and the paragraphs after it. */
export function faqPairs(html) {
  const m = html.match(/<h2 id="faq"[^>]*>[\s\S]*?(?=<h2[\s>]|<\/article>|<\/main>)/);
  if (!m) return [];
  const pairs = [];
  for (const part of m[0].split(/<h3[^>]*>/).slice(1)) {
    const [q, rest] = part.split(/<\/h3>/);
    const a = text(rest || '');
    if (q && a) pairs.push({ q: text(q), a });
  }
  return pairs;
}

function breadcrumb(info) {
  if (info.urlPath === '/') return null;
  const items = [{ name: 'All tools', item: `${SITE}/` }];
  if (info.isGuide) items.push({ name: 'Guides', item: `${SITE}/guides/` });
  if (info.urlPath.startsWith('/iso-9001-documents/') && info.urlPath !== '/iso-9001-documents/') items.push({ name: 'ISO 9001 documents', item: `${SITE}/iso-9001-documents/` });
  items.push({ name: info.h1, item: SITE + info.urlPath });
  return { '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: items.map((x, i) => ({ '@type': 'ListItem', position: i + 1, ...x })) };
}

/** Enrich a page's own JSON-LD (WebApplication / Article) with fields every page should carry. */
function enrichJsonLd(html, info, image, modified) {
  return html.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g, (whole, body) => {
    let o;
    try { o = JSON.parse(body); } catch { throw new Error(`${info.urlPath}: JSON-LD does not parse`); }
    if (o['@type'] === 'WebApplication' || o['@type'] === 'SoftwareApplication') {
      Object.assign(o, {
        description: o.description || info.description,
        url: SITE + info.urlPath,
        image,
        inLanguage: 'en',
        isAccessibleForFree: true,
        browserRequirements: 'Requires JavaScript. Runs in any modern browser; data stays on the device.',
        publisher: o.publisher || ORG,
      });
    } else if (o['@type'] === 'Article') {
      Object.assign(o, {
        description: o.description || info.description,
        image,
        inLanguage: 'en',
        author: { ...ORG },
        publisher: PUBLISHER,
        mainEntityOfPage: SITE + info.urlPath,
      });
      if (modified) o.dateModified = modified;
    }
    return ld(o);
  });
}

export function enhance(html, urlPath, { srcFile, publicDir = 'public' } = {}) {
  const info = pageInfo(html, urlPath);
  const slug = ogSlug(urlPath);
  const imgPath = existsSync(`${publicDir}/og/${slug}.jpg`) ? `/og/${slug}.jpg` : '/og/default.jpg';
  const image = SITE + imgPath;
  const modified = srcFile ? lastModified(srcFile) : null;
  const has = (re) => re.test(html);
  const tags = [
    '<link rel="icon" href="/favicon.ico" sizes="32x32">',
    '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
  ];
  if (!info.noindex) {
    if (!has(/property="og:title"/)) tags.push(`<meta property="og:title" content="${attr(info.title)}">`);
    if (!has(/property="og:description"/)) tags.push(`<meta property="og:description" content="${attr(info.description)}">`);
    if (!has(/property="og:type"/)) tags.push('<meta property="og:type" content="website">');
    tags.push(
      `<meta property="og:url" content="${SITE}${urlPath}">`,
      `<meta property="og:site_name" content="${SITE_NAME}">`,
      '<meta property="og:locale" content="en_GB">',
      `<meta property="og:image" content="${image}">`,
      '<meta property="og:image:width" content="1200">',
      '<meta property="og:image:height" content="630">',
      `<meta property="og:image:alt" content="${attr(info.h1 || info.title)}">`,
      '<meta name="twitter:card" content="summary_large_image">',
    );
    if (info.isGuide && modified) tags.push(`<meta property="article:modified_time" content="${modified}">`);
    const crumbs = breadcrumb(info);
    if (crumbs) tags.push(ld(crumbs));
    if (urlPath === '/') {
      tags.push(ld({ '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, alternateName: 'QMS Tools', url: `${SITE}/`, inLanguage: 'en', publisher: PUBLISHER }));
    }
    const faq = info.isGuide ? faqPairs(html) : [];
    if (faq.length) {
      tags.push(ld({ '@context': 'https://schema.org', '@type': 'FAQPage',
        mainEntity: faq.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }));
    }
  }
  let out = enrichJsonLd(html, info, image, modified);
  out = out.replace('</head>', `${tags.join('\n')}\n</head>`);
  return { html: out, info, modified };
}
