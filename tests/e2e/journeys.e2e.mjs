// Browser tests of the main customer journeys, against dist/ and the real Worker code.
// Run: npm run build && npm run test:e2e   (needs Playwright's Chromium; CI installs it)
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { startServer } from './server.mjs';
import { verifyPass } from '../../src/lib/pro.js';

const { chromium } = createRequire(import.meta.url)('playwright');
let browser, srv;
before(async () => { srv = await startServer(); browser = await chromium.launch(); });
after(async () => { await browser?.close(); await srv?.close(); });

// Every page must work with no outside network: block everything that is not our server.
async function newPage(opts = {}) {
  const ctx = await browser.newContext({ acceptDownloads: true, ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  return { page, ctx, errors };
}

test('OEE: the worked example gives the documented 52.9% and exports an Excel file', async () => {
  const { page, ctx, errors } = await newPage();
  await page.goto(`${srv.base}/oee-calculator/`);
  await page.click('#example');
  await assert.doesNotReject(page.waitForFunction(() => document.getElementById('r-oee').textContent === '52.9%'));
  const dl = page.waitForEvent('download');
  await page.click('#xlsx');
  assert.match((await dl).suggestedFilename(), /^oee-\d{4}-\d{2}-\d{2}\.xlsx$/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('OEE: performance over 100% shows a warning and no negative loss', async () => {
  const { page, ctx } = await newPage();
  await page.goto(`${srv.base}/oee-calculator/`);
  for (const [id, v] of Object.entries({ planned: 60, downtime: 0, cycle: 120, total: 60, good: 60 })) await page.fill(`#${id}`, String(v));
  await page.waitForFunction(() => document.getElementById('msg').textContent.includes('above 100%'));
  const cells = await page.$$eval('#losses td.num', (tds) => tds.map((t) => t.textContent));
  assert.ok(!cells.some((c) => c.startsWith('-')), `no negative minutes: ${cells}`);
  await ctx.close();
});

test('Cp/Cpk: the example calculates a Cpk with no script errors', async () => {
  const { page, ctx, errors } = await newPage();
  await page.goto(`${srv.base}/cpk-calculator/`);
  await page.click('#example');
  await page.waitForFunction(() => /\d/.test(document.getElementById('r-cpk').textContent));
  const shown = Number(await page.textContent('#r-cpk'));
  assert.ok(Number.isFinite(shown) && shown > 0, `Cpk shown: ${shown}`);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('checkout in test mode: pay, verify, pass saved and valid', async () => {
  const { page, ctx, errors } = await newPage({ timezoneId: 'Asia/Kolkata' });
  // Stand-in for Razorpay's checkout.js: "paying" asks the test server to capture the payment.
  await ctx.route('https://checkout.razorpay.com/v1/checkout.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `
    window.Razorpay = class { constructor(o) { this.o = o; window.__rzpOptions = o; } on() {}
      async open() { const r = await (await fetch('/__test/pay?order=' + this.o.order_id)).json(); this.o.handler(r); } };` }));
  await page.goto(`${srv.base}/pricing/`);
  await page.waitForSelector('button[data-plan="year"]');
  assert.equal(await page.isVisible('#test-mode'), true, 'test-mode banner shown');
  assert.equal(await page.inputValue('#currency'), 'INR');
  await page.click('button[data-plan="year"]');
  await page.waitForSelector('#pay-msg.ok');
  assert.match(await page.textContent('#pay-msg'), /Payment received\. 1-year pass is active until \d{4}-\d{2}-\d{2}/);
  const opts = await page.evaluate(() => window.__rzpOptions);
  assert.equal(opts.amount, 99900, 'amount comes from the server catalogue');
  assert.equal(opts.key, 'rzp_test_e2e');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('qmstools.pro.v1')).pass);
  const v = await verifyPass(saved, srv.publicKeyJwk);
  assert.equal(v.ok, true); assert.equal(v.plan, 'year');
  assert.equal(srv.kv.size, 1, 'one pass issued');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('checkout stays closed when payments are not ready', async () => {
  const off = await startServer({ payments: false });
  const { page, ctx } = await newPage();
  await page.goto(`${off.base}/pricing/`);
  await page.waitForSelector('#plans button');
  assert.equal(await page.$$eval('#plans button', (bs) => bs.every((b) => b.disabled && b.textContent === 'Payments open soon')), true);
  assert.equal(await page.isVisible('#cur-field'), false);
  await ctx.close(); await off.close();
});

// All pages from the sitemap plus the ones kept out of it.
const pages = [...readFileSync('dist/sitemap.xml', 'utf8').matchAll(/<loc>https:\/\/qmstools\.flow360\.tech(\/[^<]*)<\/loc>/g)].map((m) => m[1])
  .concat(['/workspace/', '/account/', '/pro/']);

test(`mobile (375 px): no sideways scrolling and no script errors on ${pages.length} pages`, async () => {
  const { page, ctx, errors } = await newPage({ viewport: { width: 375, height: 800 }, isMobile: true, hasTouch: true });
  const wide = [];
  for (const p of new Set(pages)) {
    await page.goto(`${srv.base}${p}`, { waitUntil: 'load' });
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    if (w > 376) wide.push(`${p} (${w}px)`);
    const h1 = await page.$$eval('h1', (h) => h.length);
    assert.equal(h1, 1, `${p} has one h1`);
  }
  assert.deepEqual(wide, [], 'pages wider than the phone screen');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('basic accessibility: every form field has a label and every image has alt text', async () => {
  const { page, ctx } = await newPage();
  const problems = [];
  for (const p of new Set(pages)) {
    await page.goto(`${srv.base}${p}`, { waitUntil: 'load' });
    problems.push(...(await page.evaluate((path) => {
      const out = [];
      for (const el of document.querySelectorAll('input:not([type=hidden]):not([type=button]):not([type=submit]), select, textarea')) {
        if (el.closest('[hidden]') || el.offsetParent === null) continue;
        const named = el.labels?.length || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.title;
        if (!named) out.push(`${path}: unlabelled ${el.tagName.toLowerCase()}#${el.id || '?'}`);
      }
      for (const img of document.querySelectorAll('img')) if (!img.hasAttribute('alt')) out.push(`${path}: img without alt ${img.src.slice(0, 60)}`);
      return out;
    }, p)));
  }
  assert.deepEqual(problems, []);
  await ctx.close();
});

test('FMEA: ranks by risk focus by default and by AIAG-VDA AP on request', async () => {
  const { page, ctx, errors } = await newPage();
  await page.goto(`${srv.base}/fmea-rpn-calculator/`);
  await page.waitForFunction(() => document.querySelectorAll('#tbl tr').length > 1);
  assert.equal(await page.textContent('#q-fo'), 'Act now', 'quick check S9 O3 D7');
  assert.equal(await page.textContent('#q-ap'), 'AP H');
  assert.equal(await page.textContent('#l-h'), 'Act now');
  await page.selectOption('#rank', 'ap');
  assert.equal(await page.textContent('#l-h'), 'High (H)');
  const dl = page.waitForEvent('download');
  await page.click('#xlsx');
  assert.match((await dl).suggestedFilename(), /^fmea-/);
  assert.deepEqual(errors, []);
  await ctx.close();
});
