import { test } from 'node:test';
import assert from 'node:assert/strict';
import { utm, LEGACY_SLUGS } from '../site.mjs';
import { loadPosts } from '../scripts/build.mjs';

test('utm tags outbound links', () => {
  const u = new URL(utm('https://qmstools.flow360.tech/cpk-calculator/', 'defect-to-capa'));
  assert.equal(u.pathname, '/cpk-calculator/');
  assert.equal(u.searchParams.get('utm_source'), 'flow360');
  assert.equal(u.searchParams.get('utm_campaign'), 'defect-to-capa');
});

test('posts have unique slugs and h1s, and no zedisoqms blog links', () => {
  const posts = loadPosts();
  assert.ok(posts.length >= 3);
  assert.equal(new Set(posts.map((p) => p.meta.slug)).size, posts.length);
  assert.equal(new Set(posts.map((p) => p.meta.h1)).size, posts.length);
  for (const p of posts) assert.ok(!/zedisoqms\.com\/blog|zed:\/blog/.test(p.body), p.meta.slug);
});

test('worked-example arithmetic in posts', () => {
  assert.equal(Math.round(37 / 2400 * 1e6), 15417);
  assert.equal(Math.round(3 / 9000 * 1e6), 333);
  assert.equal((412 / 450 * 100).toFixed(1), '91.6');
  assert.equal(Math.round(186 / 412000 * 1e6), 451);
  assert.equal((0.88 * 0.92 * 0.985 * 100).toFixed(1), '79.7');
  assert.ok(LEGACY_SLUGS.includes('defect-to-capa'));
});

test('more worked-example arithmetic', () => {
  assert.equal(Math.round(4 / 62 * 100), 6);
  assert.equal(Math.round(9 / 21 * 100), 43);
  assert.deepEqual([5 * 4 * 4, 3 * 5 * 3, 3 * 4 * 3, 2 * 3 * 2, 1 * 3 * 3], [80, 45, 36, 12, 9]);
});

test('every legacy flow360.tech blog URL has a post', () => {
  const slugs = new Set(loadPosts().map((p) => p.meta.slug));
  for (const s of LEGACY_SLUGS) assert.ok(slugs.has(s), s);
});

test('worker serves the blog only on www.flow360.tech', async () => {
  const { route } = await import('../../worker/index.js');
  const assets = { fetch: async (req) => {
    const p = new URL(req.url).pathname;
    if (p === '/blog/defect-to-capa/') return new Response('post', { status: 200 });
    if (p === '/blog/404') return new Response('blog 404', { status: 200 });
    return new Response('tools 404', { status: 404 });
  } };
  const env = { ASSETS: assets };
  let r = await route(new Request('https://qmstools.flow360.tech/blog/defect-to-capa/?a=1'), env);
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), 'https://www.flow360.tech/blog/defect-to-capa/?a=1');
  r = await route(new Request('https://www.flow360.tech/blog'), env);
  assert.equal(r.headers.get('location'), 'https://www.flow360.tech/blog/');
  r = await route(new Request('https://www.flow360.tech/blog/defect-to-capa/'), env);
  assert.equal(await r.text(), 'post');
  r = await route(new Request('https://www.flow360.tech/blog/nope/'), env);
  assert.equal(r.status, 404);
  assert.equal(await r.text(), 'blog 404');
});
