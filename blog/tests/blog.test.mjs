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
