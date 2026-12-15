import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { priceFor, verifyCheckoutSignature, verifyWebhookSignature, checkOrder, handle, paymentsReady, keysMatch } from '../worker/payments.js';
import { readFileSync } from 'node:fs';
import { PRO_FREE, PASS_PUBLIC_KEY } from '../src/lib/pro.js';
import { verifyPass } from '../src/lib/pro.js';

// Razorpay's documented checks: checkout signature = HMAC-SHA256(order_id + "|" + payment_id, key secret);
// webhook signature = HMAC-SHA256(raw body, webhook secret). Node's own crypto is the independent reference.
// https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/build-integration/
const SECRET = 'test_key_secret', WH = 'test_webhook_secret';
const ref = (secret, msg) => createHmac('sha256', secret).update(msg).digest('hex');

test('prices come from the catalogue, in paise and cents', () => {
  assert.deepEqual(priceFor('year', 'INR'), { amount: 99900, currency: 'INR' });
  assert.deepEqual(priceFor('month', 'USD'), { amount: 500, currency: 'USD' });
  assert.equal(priceFor('year', 'EUR'), null);
  assert.equal(priceFor('free', 'INR'), null);
});

test('checkout and webhook signatures match an independent HMAC', async () => {
  const sig = ref(SECRET, 'order_ABC|pay_XYZ');
  assert.equal(await verifyCheckoutSignature('order_ABC', 'pay_XYZ', sig, SECRET), true);
  assert.equal(await verifyCheckoutSignature('order_ABC', 'pay_OTHER', sig, SECRET), false);
  assert.equal(await verifyCheckoutSignature('order_ABC', 'pay_XYZ', sig, 'wrong'), false);
  const body = '{"event":"payment.captured"}';
  assert.equal(await verifyWebhookSignature(body, ref(WH, body), WH), true);
  assert.equal(await verifyWebhookSignature(body + ' ', ref(WH, body), WH), false);
});

test('an order must be paid, for a known plan, at the listed amount', () => {
  assert.deepEqual(checkOrder({ amount: 99900, currency: 'INR', status: 'paid', notes: { plan: 'year' } }), { ok: true, plan: 'year' });
  assert.equal(checkOrder({ amount: 100, currency: 'INR', status: 'paid', notes: { plan: 'year' } }).ok, false);
  assert.equal(checkOrder({ amount: 99900, currency: 'INR', status: 'attempted', notes: { plan: 'year' } }).ok, false);
  assert.equal(checkOrder({ amount: 2900, currency: 'USD', status: 'paid', notes: {} }).ok, false);
});

// A fake Razorpay API and KV store for the end-to-end flow.
async function setup() {
  const p = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const kv = new Map();
  const env = {
    PAYMENTS_LIVE: '1', RAZORPAY_KEY_ID: 'rzp_test_x', RAZORPAY_KEY_SECRET: SECRET, RAZORPAY_WEBHOOK_SECRET: WH,
    PASS_PRIVATE_KEY: JSON.stringify(await crypto.subtle.exportKey('jwk', p.privateKey)),
    ORDERS: { get: async (k) => (kv.has(k) ? JSON.parse(kv.get(k)) : null), put: async (k, v) => kv.set(k, v) },
  };
  const pub = await crypto.subtle.exportKey('jwk', p.publicKey);
  const orders = new Map(), payments = new Map(), calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push([init.method || 'GET', url]);
    const path = url.replace('https://api.razorpay.com/v1', '');
    if (path === '/orders' && init.method === 'POST') { const b = JSON.parse(init.body); const o = { id: 'order_T1', ...b, status: 'created' }; orders.set(o.id, o); return Response.json(o); }
    const m = path.match(/^\/orders\/(.+)$/); if (m) return orders.has(m[1]) ? Response.json(orders.get(m[1])) : new Response('{}', { status: 404 });
    const pm = path.match(/^\/payments\/(.+)$/); if (pm) return Response.json(payments.get(pm[1]) || { id: pm[1], order_id: 'order_T1', status: 'created' });
    return new Response('{}', { status: 404 });
  };
  const post = (path, body, headers = {}) => handle(new Request('https://qmstools.flow360.tech' + path, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers }), env, { fetchImpl, now: () => new Date('2026-12-08T10:00:00Z'), publicKeyJwk: pub });
  const get = (path) => handle(new Request('https://qmstools.flow360.tech' + path), env, { fetchImpl, publicKeyJwk: pub });
  return { env, kv, orders, payments, calls, post, get, pub };
}

test('end to end: order at list price, verify, one pass per order, recover', async () => {
  const t = await setup();
  const o = await (await t.post('/api/order', { plan: 'year', currency: 'INR', amount: 1 })).json();
  assert.equal(o.amount, 99900, 'amount from the catalogue, not the request');
  // Not paid yet: refused.
  const sig = ref(SECRET, `${o.orderId}|pay_1`);
  assert.equal((await t.post('/api/verify', { razorpay_order_id: o.orderId, razorpay_payment_id: 'pay_1', razorpay_signature: sig })).status, 402);
  t.orders.get(o.orderId).status = 'paid';
  assert.equal((await t.post('/api/verify', { razorpay_order_id: o.orderId, razorpay_payment_id: 'pay_1', razorpay_signature: 'bad' })).status, 400);
  const v1 = await (await t.post('/api/verify', { razorpay_order_id: o.orderId, razorpay_payment_id: 'pay_1', razorpay_signature: sig })).json();
  assert.equal(v1.plan, 'year'); assert.equal(v1.exp, '2027-12-07');
  const check = await verifyPass(v1.pass, t.pub, new Date('2026-12-08T10:00:00Z'));
  assert.equal(check.ok, true); assert.equal(check.plan, 'year');
  // Webhook for the same order issues nothing new.
  const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { order_id: o.orderId } } } });
  assert.equal((await t.post('/api/webhook', body, { 'x-razorpay-signature': ref(WH, body) })).status, 200);
  assert.equal((await t.post('/api/webhook', body, { 'x-razorpay-signature': 'forged' })).status, 400);
  const v2 = await (await t.post('/api/verify', { razorpay_order_id: o.orderId, razorpay_payment_id: 'pay_1', razorpay_signature: sig })).json();
  assert.equal(v2.pass, v1.pass, 'idempotent on order id');
  assert.equal(t.kv.size, 1);
  const stored = JSON.parse([...t.kv.values()][0]);
  assert.deepEqual(Object.keys(stored).sort(), ['exp', 'issued', 'pass', 'plan'], 'no personal or card data stored');
  const r = await (await t.post('/api/recover', { orderId: o.orderId, paymentId: 'pay_1' })).json();
  assert.equal(r.pass, v1.pass);
});

test('a tampered order amount is never accepted', async () => {
  const t = await setup();
  const o = await (await t.post('/api/order', { plan: 'team', currency: 'USD' })).json();
  Object.assign(t.orders.get(o.orderId), { status: 'paid', amount: 100 });
  const sig = ref(SECRET, `${o.orderId}|pay_9`);
  assert.equal((await t.post('/api/verify', { razorpay_order_id: o.orderId, razorpay_payment_id: 'pay_9', razorpay_signature: sig })).status, 402);
  assert.equal(t.kv.size, 0);
});

test('a captured payment counts as paid before the order status catches up', async () => {
  const t = await setup();
  const o = await (await t.post('/api/order', { plan: 'month', currency: 'INR' })).json();
  t.orders.get(o.orderId).status = 'attempted';
  const sig = ref(SECRET, `${o.orderId}|pay_2`);
  // Payment authorised but not captured: still refused.
  t.payments.set('pay_2', { id: 'pay_2', order_id: o.orderId, status: 'authorized', amount: 14900, currency: 'INR' });
  assert.equal((await t.post('/api/verify', { razorpay_order_id: o.orderId, razorpay_payment_id: 'pay_2', razorpay_signature: sig })).status, 402);
  // Captured, but for a smaller amount: refused.
  t.payments.set('pay_2', { id: 'pay_2', order_id: o.orderId, status: 'captured', amount: 100, currency: 'INR' });
  assert.equal((await t.post('/api/verify', { razorpay_order_id: o.orderId, razorpay_payment_id: 'pay_2', razorpay_signature: sig })).status, 402);
  // Captured, full amount, this order: accepted.
  t.payments.set('pay_2', { id: 'pay_2', order_id: o.orderId, status: 'captured', amount: 14900, currency: 'INR' });
  const v = await (await t.post('/api/verify', { razorpay_order_id: o.orderId, razorpay_payment_id: 'pay_2', razorpay_signature: sig })).json();
  assert.equal(v.plan, 'month');
  assert.equal((await verifyPass(v.pass, t.pub, new Date('2026-12-08T10:00:00Z'))).ok, true);
});

test('a captured payment for another order does not pay this one', () => {
  const order = { id: 'order_A', amount: 99900, currency: 'INR', status: 'attempted', notes: { plan: 'year' } };
  assert.equal(checkOrder(order, { status: 'captured', order_id: 'order_B', amount: 99900, currency: 'INR' }).ok, false);
  assert.equal(checkOrder(order, { status: 'captured', order_id: 'order_A', amount: 99900, currency: 'USD' }).ok, false);
});

test('payments stay closed until every piece is in place', async () => {
  const t = await setup();
  assert.deepEqual(paymentsReady(t.env, t.pub), { ready: true, missing: [], mode: 'test' });
  assert.deepEqual(await (await t.get('/api/pay/config')).json(), { live: true, mode: 'test', keyId: 'rzp_test_x' });
  // Each missing piece closes payments, and the routes answer 503 without calling Razorpay.
  for (const [k, v] of [['PAYMENTS_LIVE', '0'], ['RAZORPAY_KEY_SECRET', ''], ['RAZORPAY_WEBHOOK_SECRET', ''], ['PASS_PRIVATE_KEY', ''], ['RAZORPAY_KEY_ID', 'key_without_prefix']]) {
    const env = { ...t.env, [k]: v };
    assert.equal(paymentsReady(env, t.pub).ready, false, k);
  }
  assert.ok(paymentsReady(t.env, null).missing.includes('PASS_PUBLIC_KEY'));
  // Live keys are refused only while Pro is set to always free; test keys may run any time.
  const live = { ...t.env, RAZORPAY_KEY_ID: 'rzp_live_x' };
  assert.deepEqual(paymentsReady(live, t.pub, true, []).missing, ['PRO_FREE']);
  assert.deepEqual(paymentsReady(live, t.pub, false, []), { ready: true, missing: [], mode: 'live' });
  // Live sales also need the seller's legal name, address and grievance officer published.
  assert.deepEqual(paymentsReady(live, t.pub, false, ['legalName']).missing, ['BUSINESS_DETAILS']);
  assert.equal(paymentsReady(t.env, t.pub, true, ['legalName']).ready, true, 'test mode does not need them');
  assert.equal(paymentsReady(t.env, t.pub, true).ready, true);
  const other = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const otherPub = await crypto.subtle.exportKey('jwk', other.publicKey);
  assert.ok(paymentsReady(t.env, otherPub).missing.includes('PASS_KEYS_MATCH'), 'a private key that does not match the public key is refused');
  assert.equal(keysMatch(t.env.PASS_PRIVATE_KEY, t.pub), true);
  t.env.PAYMENTS_LIVE = '0';
  const before = t.calls.length;
  assert.equal((await t.post('/api/order', { plan: 'year', currency: 'INR' })).status, 503);
  assert.equal(t.calls.length, before);
  assert.deepEqual(await (await t.get('/api/pay/config')).json(), { live: false, mode: null });
});

test('checkout calls from another site are refused', async () => {
  const t = await setup();
  assert.equal((await t.post('/api/order', { plan: 'year', currency: 'INR' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await t.post('/api/order', { plan: 'year', currency: 'INR' }, { origin: 'https://qmstools.flow360.tech' })).status, 200);
});

test('committed settings agree: payments on means a public key in the site', () => {
  const cfg = JSON.parse(readFileSync('wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  if (cfg.vars.PAYMENTS_LIVE === '1') {
    assert.ok(PASS_PUBLIC_KEY && PASS_PUBLIC_KEY.x && PASS_PUBLIC_KEY.y, 'PASS_PUBLIC_KEY must be filled in');
  } else {
    assert.equal(cfg.vars.PAYMENTS_LIVE, '0');
  }
  if (PRO_FREE === false) assert.ok(PASS_PUBLIC_KEY, 'with the paywall forced on, passes must be checkable');
  assert.ok([true, false, 'until-live'].includes(PRO_FREE));
});

test('seller details block shows only real details and flags what is missing', async () => {
  const { businessBlock, businessMissing, BUSINESS } = await import('../src/lib/business.js');
  const full = { ...BUSINESS, showName: 'full', businessName: '', legalName: 'Acme Quality', entityType: 'sole proprietorship', address: '1 Main Road, Pune 411001', grievanceOfficer: { name: 'A. Person', designation: 'Proprietor' }, courtsCity: 'Pune' };
  assert.deepEqual(businessMissing(full), []);
  assert.match(businessBlock(full), /Acme Quality \(sole proprietorship\)/);
  assert.doesNotMatch(businessBlock(full), /will be listed here/);
  assert.ok(businessMissing({ ...full, address: ' ' }).includes('address'));
  const empty = { ...BUSINESS, legalName: '', address: '', grievanceOfficer: { name: '', designation: '' } };
  assert.match(businessBlock(empty), /The registered business name, business address and grievance officer will be listed here/);
  assert.match(businessBlock({ ...full, address: '' }), /The business address will be listed here/);
  assert.match(businessBlock({ ...full, legalName: '<b>x</b>' }), /&lt;b&gt;x&lt;\/b&gt;/);
});

test('the proprietor name shows only where showName allows, and hiding it fully blocks live sales', async () => {
  const { businessBlock, businessMissing, BUSINESS } = await import('../src/lib/business.js');
  const b = { ...BUSINESS, legalName: 'Asha Rao', businessName: 'Rao Traders', grievanceOfficer: { name: 'Asha Rao', designation: 'Proprietor' } };
  const count = (h) => (h.match(/Asha Rao/g) || []).length;
  assert.equal(count(businessBlock({ ...b, showName: 'full' })), 2);
  const g = businessBlock({ ...b, showName: 'grievance' });
  assert.equal(count(g), 1, 'grievance mode names the officer only');
  assert.match(g, /Rao Traders \(sole proprietorship\)/);
  assert.deepEqual(businessMissing({ ...b, showName: 'grievance' }), []);
  const n = businessBlock({ ...b, showName: 'none' });
  assert.equal(count(n), 0);
  assert.match(n, /Grievance Officer, Rao Traders, connect@flow360\.tech/);
  assert.doesNotMatch(n, /will be listed here/);
  assert.deepEqual(businessMissing({ ...b, showName: 'none' }), ['showName'], 'live keys are refused when no name is shown');
  assert.notEqual(BUSINESS.showName, 'none', 'payments are live: hiding the name fully would switch checkout off');
});

test('a Razorpay failure tells the buyer which step failed and why, without secrets', async () => {
  const { handle: h, errorDetail } = await import('../worker/payments.js');
  const t = await setup();
  const fail = async () => Response.json({ error: { code: 'BAD_REQUEST_ERROR', description: 'Authentication failed for rzp_test_x' } }, { status: 401 });
  const r = await h(new Request('https://qmstools.flow360.tech/api/order', { method: 'POST', body: JSON.stringify({ plan: 'week', currency: 'INR' }) }), t.env, { fetchImpl: fail, publicKeyJwk: t.pub });
  assert.equal(r.status, 502);
  const b = await r.json();
  assert.equal(b.detail, 'Razorpay /orders answered 401: Authentication failed for rzp_…');
  assert.match(b.error, /^Payment service error \(order: Razorpay \/orders answered 401/);
  assert.doesNotMatch(JSON.stringify(b), new RegExp(SECRET));
  assert.equal(errorDetail(new Error('D1_ERROR: no such table: orders')), 'order store not set up (D1 migration missing)');
  assert.equal(errorDetail(new Error('boom')), 'server error');
});
