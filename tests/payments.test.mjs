import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { priceFor, verifyCheckoutSignature, verifyWebhookSignature, checkOrder, handle } from '../worker/payments.js';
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
    RAZORPAY_KEY_ID: 'rzp_test_x', RAZORPAY_KEY_SECRET: SECRET, RAZORPAY_WEBHOOK_SECRET: WH,
    PASS_PRIVATE_KEY: JSON.stringify(await crypto.subtle.exportKey('jwk', p.privateKey)),
    ORDERS: { get: async (k) => (kv.has(k) ? JSON.parse(kv.get(k)) : null), put: async (k, v) => kv.set(k, v) },
  };
  const orders = new Map(), calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push([init.method || 'GET', url]);
    const path = url.replace('https://api.razorpay.com/v1', '');
    if (path === '/orders' && init.method === 'POST') { const b = JSON.parse(init.body); const o = { id: 'order_T1', ...b, status: 'created' }; orders.set(o.id, o); return Response.json(o); }
    const m = path.match(/^\/orders\/(.+)$/); if (m) return orders.has(m[1]) ? Response.json(orders.get(m[1])) : new Response('{}', { status: 404 });
    const pm = path.match(/^\/payments\/(.+)$/); if (pm) return Response.json({ id: pm[1], order_id: 'order_T1' });
    return new Response('{}', { status: 404 });
  };
  const post = (path, body, headers = {}) => handle(new Request('https://qmstools.flow360.tech' + path, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers }), env, { fetchImpl, now: () => new Date('2026-12-08T10:00:00Z') });
  return { env, kv, orders, calls, post, pub: await crypto.subtle.exportKey('jwk', p.publicKey) };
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
