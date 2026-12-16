import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { handleStore, storeReady, checkStoreOrder, readToken } from '../worker/store.js';
import { PRODUCTS, storePrice, storeCurrencies, bundleValue, INR_PER_USD } from '../src/lib/store.js';

const SECRET = 'test_key_secret';
const ref = (msg) => createHmac('sha256', SECRET).update(msg).digest('hex');
const NOW = new Date('2026-12-16T10:00:00Z');

test('catalogue: rupee prices are the US$ price at the stated rate, ending in 99, bundle cheaper than its parts', () => {
  for (const p of PRODUCTS) {
    assert.equal(p.inr % 100, 99, p.id);
    assert.ok(Math.abs(p.inr - p.usd * INR_PER_USD) <= 50, `${p.id}: ₹${p.inr} vs US$${p.usd} x ${INR_PER_USD}`);
  }
  const b = PRODUCTS.find((p) => p.bundle);
  assert.ok(b.usd < bundleValue(b));
  assert.deepEqual(storeCurrencies(), ['USD', 'INR']);
  assert.deepEqual(storePrice('ncr-capa-toolkit', 'INR'), { amount: 69900, currency: 'INR' });
  assert.equal(storePrice('ncr-capa-toolkit', 'EUR'), null);
  assert.equal(storePrice('year', 'INR'), null, 'Pro plans are not store products');
});

test('a store order needs a captured payment for the full catalogue amount', () => {
  const order = { id: 'order_A', amount: 900, currency: 'USD', notes: { kind: 'store', product: 'iso-9001-internal-audit-toolkit' } };
  const pay = { status: 'captured', order_id: 'order_A', amount: 900, currency: 'USD' };
  assert.deepEqual(checkStoreOrder(order, pay), { ok: true, product: 'iso-9001-internal-audit-toolkit' });
  assert.equal(checkStoreOrder({ ...order, amount: 100 }, { ...pay, amount: 100 }).ok, false, 'tampered amount');
  assert.equal(checkStoreOrder(order, { ...pay, status: 'refunded' }).ok, false, 'refunded');
  assert.equal(checkStoreOrder(order, { ...pay, status: 'authorized' }).ok, false);
  assert.equal(checkStoreOrder(order, { ...pay, order_id: 'order_B' }).ok, false, 'payment for another order');
  assert.equal(checkStoreOrder({ ...order, notes: { plan: 'year' } }, pay).ok, false, 'Pro order is not a store order');
});

function setup(extra = {}) {
  const files = new Map([['store/' + PRODUCTS[1].file, 'ZIPBYTES']]);
  const env = {
    STORE_OPEN: '1', RAZORPAY_KEY_ID: 'rzp_test_x', RAZORPAY_KEY_SECRET: SECRET,
    STORE_FILES: { get: async (k) => (files.has(k) ? { body: files.get(k) } : null) }, ...extra,
  };
  const orders = new Map(), payments = new Map();
  const fetchImpl = async (url, init = {}) => {
    const path = url.replace('https://api.razorpay.com/v1', '');
    if (path === '/orders' && init.method === 'POST') { const o = { id: `order_${orders.size + 1}`, ...JSON.parse(init.body), status: 'created' }; orders.set(o.id, o); return Response.json(o); }
    const m = path.match(/^\/(orders|payments)\/(.+)$/);
    const row = m && (m[1] === 'orders' ? orders : payments).get(m[2]);
    return row ? Response.json(row) : Response.json({ error: { description: 'not found' } }, { status: 400 });
  };
  const call = (path, body, method = body ? 'POST' : 'GET') => handleStore(new Request('https://qmstools.flow360.tech' + path, { method, body: body && JSON.stringify(body) }), env, { fetchImpl, now: () => NOW });
  return { env, orders, payments, call };
}

test('end to end: order at list price, verify, download, recover, refund stops new links', async () => {
  const t = setup();
  const id = PRODUCTS[1].id;
  const o = await (await t.call('/api/store/order', { product: id, currency: 'INR', amount: 1 })).json();
  assert.equal(o.amount, PRODUCTS[1].inr * 100, 'amount from the catalogue, not the request');
  assert.equal(t.orders.get(o.orderId).notes.kind, 'store');
  const verify = { razorpay_order_id: o.orderId, razorpay_payment_id: 'pay_1', razorpay_signature: ref(`${o.orderId}|pay_1`) };
  assert.equal((await t.call('/api/store/verify', { ...verify, razorpay_signature: 'forged' })).status, 400);
  t.payments.set('pay_1', { id: 'pay_1', order_id: o.orderId, status: 'authorized', amount: o.amount, currency: 'INR' });
  assert.equal((await t.call('/api/store/verify', verify)).status, 402, 'not captured yet');
  t.payments.get('pay_1').status = 'captured';
  const v = await (await t.call('/api/store/verify', verify)).json();
  assert.equal(v.product, id);
  const dl = await t.call(v.url);
  assert.equal(dl.status, 200);
  assert.equal(await dl.text(), 'ZIPBYTES');
  assert.match(dl.headers.get('content-disposition'), /attachment; filename="qms-tools-ncr-capa-toolkit/);
  // A tampered token or one for another product is refused.
  const [body] = new URL(v.url, 'https://x').searchParams.get('t').split('.');
  assert.equal((await t.call(`/api/store/download?t=${body}.AAAA`)).status, 403);
  // Recover gives a fresh link without the checkout signature; refunded payments get none.
  assert.equal((await t.call('/api/store/recover', { orderId: o.orderId, paymentId: 'pay_1' })).status, 200);
  t.payments.get('pay_1').status = 'refunded';
  assert.equal((await t.call('/api/store/recover', { orderId: o.orderId, paymentId: 'pay_1' })).status, 402);
});

test('download links expire after 24 hours', async () => {
  const t = setup();
  const o = await (await t.call('/api/store/order', { product: PRODUCTS[1].id, currency: 'USD' })).json();
  t.payments.set('pay_2', { id: 'pay_2', order_id: o.orderId, status: 'captured', amount: o.amount, currency: 'USD' });
  const v = await (await t.call('/api/store/recover', { orderId: o.orderId, paymentId: 'pay_2' })).json();
  const token = new URL(v.url, 'https://x').searchParams.get('t');
  assert.ok(await readToken(SECRET, token, new Date(NOW.getTime() + 23 * 3600000)));
  assert.equal(await readToken(SECRET, token, new Date(NOW.getTime() + 25 * 3600000)), null);
  assert.equal(await readToken('other_secret', token, NOW), null);
});

test('the store stays closed until every piece is in place', async () => {
  assert.deepEqual(storeReady(setup().env), { ready: true, missing: [], mode: 'test' });
  for (const [k, v] of [['STORE_OPEN', undefined], ['RAZORPAY_KEY_SECRET', ''], ['STORE_FILES', undefined], ['RAZORPAY_KEY_ID', 'nope']]) {
    const t = setup({ [k]: v });
    assert.equal(storeReady(t.env).ready, false, k);
    assert.deepEqual(await (await t.call('/api/store/config')).json(), { open: false, mode: null, currencies: [] });
    assert.equal((await t.call('/api/store/order', { product: PRODUCTS[0].id, currency: 'USD' })).status, 503);
  }
  const live = setup({ RAZORPAY_KEY_ID: 'rzp_live_x' }).env;
  assert.deepEqual(storeReady(live, ['legalName']).missing, ['BUSINESS_DETAILS']);
  assert.equal(storeReady(live, []).ready, true);
});

test('cross-origin store calls are refused', async () => {
  const t = setup();
  const res = await handleStore(new Request('https://qmstools.flow360.tech/api/store/order', { method: 'POST', headers: { origin: 'https://evil.example' }, body: '{}' }), t.env);
  assert.equal(res.status, 403);
});
