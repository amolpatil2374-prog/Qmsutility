// Payment endpoints for QMS Tools Pro, written for the existing `qmsutility` Cloudflare Worker.
// NOT switched on: nothing in the deploy config points at this file yet. Wiring it in is a
// separate PR, after Amol has set up Razorpay and added the secrets himself.
//
// Routes (all POST, JSON):
//   /api/order    { plan, currency: 'INR'|'USD' }            -> Razorpay order at the catalogue price
//   /api/verify   { razorpay_order_id, razorpay_payment_id, razorpay_signature } -> { pass, plan, exp }
//   /api/webhook  Razorpay webhook (payment.captured / order.paid), signature in X-Razorpay-Signature
//   /api/recover  { orderId, paymentId }                       -> the pass issued for that order
// Anything else is served from static assets (env.ASSETS).
//
// Secrets (Cloudflare Worker secrets, never in the repo): RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET,
// RAZORPAY_WEBHOOK_SECRET, PASS_PRIVATE_KEY (JWK JSON from scripts/make-pass-keys.mjs).
// KV namespace binding: ORDERS. Stored per order: plan, expiry, pass, time. No card, UPI or personal data.
import { PLANS, planById, signPass, expiryFor } from '../src/lib/pro.js';

const API = 'https://api.razorpay.com/v1';
const enc = new TextEncoder();

/** Amount in the smallest unit (paise / cents) for a plan and currency, from the catalogue only. */
export function priceFor(planId, currency) {
  const plan = planById(planId);
  if (!plan) return null;
  if (currency === 'INR') return { amount: plan.inr * 100, currency };
  if (currency === 'USD') return { amount: plan.usd * 100, currency };
  return null;
}

export async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
  return [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export function safeEqual(a, b) {
  a = String(a || ''); b = String(b || '');
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
/** Checkout handler signature: HMAC-SHA256(order_id + "|" + payment_id, key secret), hex. */
export async function verifyCheckoutSignature(orderId, paymentId, signature, keySecret) {
  if (!orderId || !paymentId || !signature || !keySecret) return false;
  return safeEqual(await hmacHex(keySecret, `${orderId}|${paymentId}`), signature);
}
/** Webhook signature: HMAC-SHA256(raw body, webhook secret), hex. */
export async function verifyWebhookSignature(rawBody, signature, webhookSecret) {
  if (!signature || !webhookSecret) return false;
  return safeEqual(await hmacHex(webhookSecret, rawBody), signature);
}

/** Does a Razorpay order match the catalogue? Returns the plan id or an error. */
export function checkOrder(order) {
  const planId = order && order.notes && order.notes.plan;
  const price = priceFor(planId, order && order.currency);
  if (!price) return { ok: false, error: 'Order is not for a known plan and currency' };
  if (order.amount !== price.amount) return { ok: false, error: 'Order amount does not match the price list' };
  if (order.status !== 'paid') return { ok: false, error: 'Order is not paid' };
  return { ok: true, plan: planId };
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const auth = (env) => 'Basic ' + btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`);
const shortRef = (orderId) => String(orderId).slice(-8);

async function razorpay(env, path, init = {}, fetchImpl = fetch) {
  const res = await fetchImpl(API + path, { ...init, headers: { authorization: auth(env), 'content-type': 'application/json', ...(init.headers || {}) } });
  if (!res.ok) throw new Error(`Razorpay ${path} answered ${res.status}`);
  return res.json();
}

/** Issue the pass for a paid order once; later calls return the same pass (idempotent on order id). */
export async function issueOnce(env, orderId, planId, now = new Date()) {
  const key = `order:${orderId}`;
  const existing = await env.ORDERS.get(key, 'json');
  if (existing) return existing;
  const plan = planById(planId);
  const exp = expiryFor(planId, now);
  const pass = await signPass({ v: 1, plan: planId, exp, ref: shortRef(orderId), seats: plan.seats }, JSON.parse(env.PASS_PRIVATE_KEY));
  const record = { plan: planId, exp, pass, issued: now.toISOString() };
  await env.ORDERS.put(key, JSON.stringify(record));
  return record;
}

export async function handle(request, env, { fetchImpl = fetch, now = () => new Date() } = {}) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
  if (request.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    if (url.pathname === '/api/order') {
      const { plan, currency } = await request.json();
      const price = priceFor(plan, currency);
      if (!price) return json({ error: 'Unknown plan or currency' }, 400);
      const order = await razorpay(env, '/orders', { method: 'POST', body: JSON.stringify({ ...price, receipt: `qt_${Date.now()}`, notes: { plan } }) }, fetchImpl);
      return json({ orderId: order.id, amount: order.amount, currency: order.currency, keyId: env.RAZORPAY_KEY_ID, plan });
    }
    if (url.pathname === '/api/verify') {
      const b = await request.json();
      if (!(await verifyCheckoutSignature(b.razorpay_order_id, b.razorpay_payment_id, b.razorpay_signature, env.RAZORPAY_KEY_SECRET))) return json({ error: 'Payment signature does not match' }, 400);
      const order = await razorpay(env, `/orders/${encodeURIComponent(b.razorpay_order_id)}`, {}, fetchImpl);
      const chk = checkOrder(order);
      if (!chk.ok) return json({ error: chk.error }, 402);
      const rec = await issueOnce(env, order.id, chk.plan, now());
      return json({ pass: rec.pass, plan: rec.plan, exp: rec.exp, orderId: order.id });
    }
    if (url.pathname === '/api/webhook') {
      const raw = await request.text();
      if (!(await verifyWebhookSignature(raw, request.headers.get('x-razorpay-signature'), env.RAZORPAY_WEBHOOK_SECRET))) return json({ error: 'Bad signature' }, 400);
      const evt = JSON.parse(raw);
      const orderId = evt?.payload?.payment?.entity?.order_id || evt?.payload?.order?.entity?.id;
      if (!['payment.captured', 'order.paid'].includes(evt.event) || !orderId) return json({ ignored: true });
      const order = await razorpay(env, `/orders/${encodeURIComponent(orderId)}`, {}, fetchImpl);
      const chk = checkOrder(order);
      if (!chk.ok) return json({ ignored: true, reason: chk.error });
      await issueOnce(env, order.id, chk.plan, now());
      return json({ ok: true });
    }
    if (url.pathname === '/api/recover') {
      const { orderId, paymentId } = await request.json();
      if (!/^order_\w+$/.test(orderId || '') || !/^pay_\w+$/.test(paymentId || '')) return json({ error: 'Enter the order id and payment id from your receipt' }, 400);
      const pay = await razorpay(env, `/payments/${encodeURIComponent(paymentId)}`, {}, fetchImpl);
      if (pay.order_id !== orderId) return json({ error: 'That payment is not for that order' }, 404);
      const rec = await env.ORDERS.get(`order:${orderId}`, 'json');
      return rec ? json({ pass: rec.pass, plan: rec.plan, exp: rec.exp }) : json({ error: 'No pass found for that order yet' }, 404);
    }
    return json({ error: 'Not found' }, 404);
  } catch (e) {
    return json({ error: 'Payment service error. Please try again, or write to connect@flow360.tech with your order id.' }, 502);
  }
}

export default { fetch: (request, env) => handle(request, env) };
export { PLANS };
