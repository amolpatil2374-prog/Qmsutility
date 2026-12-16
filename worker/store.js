// Template store: sells the toolkits in src/lib/store.js as one-off downloads. Mounted by worker/index.js.
//
// GET  /api/store/config    -> { open, mode, keyId?, currencies }  (the store page enables Buy only when open)
// POST /api/store/order     { product, currency }                  -> Razorpay order at the catalogue price
// POST /api/store/verify    { razorpay_order_id, razorpay_payment_id, razorpay_signature } -> { url, exp, product }
// POST /api/store/recover   { orderId, paymentId }                 -> a fresh download link for a paid order
// GET  /api/store/download?t=<token>                               -> the product ZIP from private R2
//
// Closed (503) until storeReady(): STORE_OPEN "1", the Razorpay key id and secret, the STORE_FILES R2
// binding, and for live keys the seller details (E-Commerce Rules 2020).
// Nothing is stored here: Razorpay's order and payment are the record. Every link is re-checked against
// Razorpay (captured, full catalogue amount), so a refunded payment gets no new link.
// Download links are signed (HMAC with the Razorpay key secret, "store|" domain), one product, 24 hours.
import { storePrice, productById, storeCurrencies, DOWNLOAD_HOURS } from '../src/lib/store.js';
import { businessMissing } from '../src/lib/business.js';
import { razorpay, verifyCheckoutSignature, errorDetail } from './payments.js';
import { json, error, hmac, safeEqual, b64urlEncode, b64urlDecode, enc, dec } from './http.js';

export function storeReady(env, sellerMissing = businessMissing()) {
  const missing = [];
  if (env.STORE_OPEN !== '1') missing.push('STORE_OPEN');
  for (const k of ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'STORE_FILES']) if (!env[k]) missing.push(k);
  const id = String(env.RAZORPAY_KEY_ID || '');
  const mode = id.startsWith('rzp_test_') ? 'test' : id.startsWith('rzp_live_') ? 'live' : null;
  if (env.RAZORPAY_KEY_ID && !mode) missing.push('RAZORPAY_KEY_ID_FORMAT');
  if (mode === 'live' && sellerMissing.length) missing.push('BUSINESS_DETAILS');
  return { ready: missing.length === 0, missing, mode };
}

/** Is this Razorpay order a store order at the catalogue price, with a captured payment for all of it? */
export function checkStoreOrder(order, payment) {
  const product = order?.notes?.kind === 'store' ? order.notes.product : null;
  const price = storePrice(product, order?.currency);
  if (!price) return { ok: false, error: 'Not a store order' };
  if (order.amount !== price.amount) return { ok: false, error: 'Order amount does not match the price list' };
  if (!payment || payment.status !== 'captured' || payment.order_id !== order.id || payment.amount !== order.amount || payment.currency !== order.currency) {
    return { ok: false, error: 'Payment is not captured for this order' };
  }
  return { ok: true, product };
}

const sign = (secret, body) => hmac(secret, `store|${body}`);

export async function makeToken(secret, orderId, product, now) {
  const body = b64urlEncode(enc.encode(JSON.stringify({ o: orderId, p: product, e: now.getTime() + DOWNLOAD_HOURS * 3600000 })));
  return `${body}.${await sign(secret, body)}`;
}

/** { o, p, e } for a valid, unexpired token; null otherwise. */
export async function readToken(secret, token, now) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig || !safeEqual(await sign(secret, body), sig)) return null;
  try {
    const t = JSON.parse(dec.decode(b64urlDecode(body)));
    return t.e > now.getTime() && productById(t.p) ? t : null;
  } catch { return null; }
}

async function linkFor(env, orderId, paymentId, fetchImpl, now) {
  const order = await razorpay(env, `/orders/${encodeURIComponent(orderId)}`, {}, fetchImpl);
  const payment = await razorpay(env, `/payments/${encodeURIComponent(paymentId)}`, {}, fetchImpl);
  const chk = checkStoreOrder(order, payment);
  if (!chk.ok) return json({ error: chk.error }, 402);
  const token = await makeToken(env.RAZORPAY_KEY_SECRET, order.id, chk.product, now);
  return json({ url: `/api/store/download?t=${token}`, product: chk.product, exp: new Date(now.getTime() + DOWNLOAD_HOURS * 3600000).toISOString(), orderId: order.id });
}

export async function handleStore(request, env, { fetchImpl = fetch, now = () => new Date() } = {}) {
  const url = new URL(request.url);
  const path = url.pathname;
  const state = storeReady(env);
  if (path === '/api/store/config') {
    return json(state.ready ? { open: true, mode: state.mode, keyId: env.RAZORPAY_KEY_ID, currencies: storeCurrencies() } : { open: false, mode: null, currencies: [] });
  }
  if (!state.ready) return error(503, 'store_closed', 'The template store is not open yet.');

  if (path === '/api/store/download' && request.method === 'GET') {
    const t = await readToken(env.RAZORPAY_KEY_SECRET, url.searchParams.get('t'), now());
    if (!t) return error(403, 'link_expired', 'This download link is not valid or has expired. Get a new one with your order id and payment id on the store page.');
    const p = productById(t.p);
    const obj = await env.STORE_FILES.get(`store/${p.file}`);
    if (!obj) { console.error({ store: 'file missing', product: p.id }); return error(404, 'file_missing', 'The file is not available right now. Please write to connect@flow360.tech with your order id.'); }
    return new Response(obj.body, { headers: { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${p.file}"`, 'cache-control': 'private, no-store' } });
  }

  if (request.method !== 'POST') return error(405, 'method', 'POST only');
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return error(403, 'origin', 'Request blocked');
  try {
    const b = await request.json().catch(() => ({}));
    if (path === '/api/store/order') {
      const price = storePrice(b.product, b.currency);
      if (!price) return error(400, 'unknown_product', 'Unknown product or currency');
      const order = await razorpay(env, '/orders', { method: 'POST', body: JSON.stringify({ ...price, receipt: `qs_${Date.now()}`, notes: { kind: 'store', product: b.product } }) }, fetchImpl);
      return json({ orderId: order.id, amount: order.amount, currency: order.currency, keyId: env.RAZORPAY_KEY_ID, product: b.product });
    }
    if (path === '/api/store/verify') {
      if (!(await verifyCheckoutSignature(b.razorpay_order_id, b.razorpay_payment_id, b.razorpay_signature, env.RAZORPAY_KEY_SECRET))) return error(400, 'signature', 'Payment signature does not match');
      return await linkFor(env, b.razorpay_order_id, b.razorpay_payment_id, fetchImpl, now());
    }
    if (path === '/api/store/recover') {
      if (!/^order_\w+$/.test(b.orderId || '') || !/^pay_\w+$/.test(b.paymentId || '')) return error(400, 'ids', 'Enter the order id and payment id from your Razorpay receipt');
      return await linkFor(env, b.orderId, b.paymentId, fetchImpl, now());
    }
    return error(404, 'not_found', 'Not found');
  } catch (e) {
    const detail = errorDetail(e);
    console.error({ store: path, error: detail });
    return json({ error: `Store service error (${detail}). Please try again, or write to connect@flow360.tech with your order id.`, detail }, 502);
  }
}
