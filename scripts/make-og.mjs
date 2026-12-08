// Dev-time: render social cards (public/og/<slug>.jpg, 1200x630) and site icons with Playwright.
// Run after a build: `npm run build && node scripts/make-og.mjs && npm run build`.
// Not part of CI (Cloudflare builds have no browser); the PNGs are committed.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { htmlPages } from './lib.mjs';
import { ogSlug } from '../src/seo.mjs';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = await import('playwright')); }

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const unesc = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const only = process.argv.slice(2); // optional slugs to (re)render

const mark = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6d63ff"/><stop offset="1" stop-color="#22c3a6"/></linearGradient></defs><rect width="64" height="64" rx="14" fill="url(#g)"/><text x="32" y="42" text-anchor="middle" font-family="Segoe UI,Arial,Helvetica,sans-serif" font-weight="800" font-size="28" fill="#fff">QT</text></svg>`;

const card = ({ kicker, title, sub, guide }) => `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0;width:1200px;height:630px;font-family:Inter,"Segoe UI",Roboto,Arial,Helvetica,sans-serif;
background:radial-gradient(900px 420px at 85% -10%,#2c2785 0,transparent 65%),#12103a;color:#fff;display:flex;flex-direction:column;padding:64px 72px}
.top{display:flex;align-items:center;gap:18px;font-size:30px;font-weight:700}.top small{font-weight:500;color:#b9b7e6;font-size:24px}
.k{margin-top:auto;display:inline-block;align-self:flex-start;background:rgba(109,99,255,.25);border:1px solid #6d63ff;color:#d9d6ff;border-radius:999px;padding:8px 20px;font-size:24px;font-weight:600}
h1{font-size:${title.length > 42 ? 60 : 72}px;line-height:1.08;margin:22px 0 18px;letter-spacing:-.5px;max-width:1050px}
p{font-size:28px;line-height:1.4;color:#c9c7ec;margin:0;max-width:1000px}
.foot{margin-top:34px;display:flex;gap:28px;font-size:22px;color:#9be8d5}
</style></head><body>
<div class="top">${mark(56)}<span>QMS Tools <small>by Flow360</small></span></div>
<span class="k">${esc(kicker)}</span><h1>${esc(title)}</h1><p>${esc(sub)}</p>
<div class="foot"><span>✓ Free, no sign-up</span><span>✓ ${guide ? 'Worked examples and sources' : 'Data stays in your browser'}</span><span>qmstools.flow360.tech</span></div>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
mkdirSync('public/og', { recursive: true });

const jobs = [{ slug: 'default', kicker: 'Quality engineering tools', title: 'Free calculators for quality engineers', sub: 'OEE, Cp/Cpk, control charts, AQL sampling, PPM, supplier OTD, 8D reports and Excel compare.' }];
for (const { file, urlPath } of htmlPages()) {
  const h = readFileSync(file, 'utf8');
  if (/noindex/.test(h) || urlPath.startsWith('/404')) continue;
  const h1 = unesc(((h.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || '').replace(/<[^>]+>/g, '').trim());
  const desc = unesc((h.match(/<meta property="og:description" content="([^"]*)"/) || h.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '');
  const crumb = unesc(((h.match(/<div class="crumbs">([\s\S]*?)<\/div>/) || [])[1] || '').replace(/<[^>]+>/g, '').split('/').pop().trim());
  const guide = urlPath.startsWith('/guides/');
  const kicker = urlPath === '/' ? 'Quality engineering tools' : guide && urlPath !== '/guides/' ? `Guide · ${crumb}` : (crumb && crumb !== 'All tools' ? crumb : 'QMS Tools');
  const title = urlPath === '/' ? 'Free calculators for quality engineers' : h1.charAt(0).toUpperCase() + h1.slice(1);
  jobs.push({ slug: ogSlug(urlPath), kicker, title, sub: desc, guide });
}
for (const j of jobs) {
  if (only.length && !only.includes(j.slug)) continue;
  await page.setContent(card(j));
  await page.screenshot({ path: `public/og/${j.slug}.jpg`, type: 'jpeg', quality: 85 });
  console.log('og:', j.slug);
}

if (!only.length) {
  writeFileSync('public/favicon.svg', mark(64));
  for (const [name, size] of [['apple-touch-icon.png', 180], ['icon-512.png', 512], ['favicon-32.png', 32]]) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<body style="margin:0">${mark(size).replace('rx="14"', name === 'apple-touch-icon.png' ? 'rx="0"' : 'rx="14"')}</body>`);
    await page.screenshot({ path: `public/${name}`, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  }
  execFileSync('convert', ['public/favicon-32.png', 'public/favicon.ico']);
  execFileSync('rm', ['public/favicon-32.png']);
}
await browser.close();
