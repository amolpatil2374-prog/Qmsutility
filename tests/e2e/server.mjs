// Local stand-in for the deployed Worker, for browser tests: serves dist/ like the ASSETS binding
// (index.html per folder, 404.html when missing) and sends /api/* to the real worker/index.js route().
// Razorpay is faked in test mode: no network, no real keys. Accounts stay off (no DB), so checkout
// runs signed out, the same as on the live site before sign-in is required.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { createHmac } from 'node:crypto';
import { route } from '../../worker/index.js';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.xml': 'application/xml', '.txt': 'text/plain', '.json': 'application/json' };
const ROOT = 'dist';

async function asset(pathname) {
  let p = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  if (p.endsWith('/')) p += 'index.html';
  for (const candidate of [p, `${p}/index.html`]) {
    try { const f = join(ROOT, candidate); if ((await stat(f)).isFile()) return { status: 200, body: await readFile(f), type: TYPES[extname(f)] || 'application/octet-stream' }; } catch { /* next */ }
  }
  return { status: 404, body: await readFile(join(ROOT, '404.html')), type: TYPES['.html'] };
}

export async function startServer({ payments = true } = {}) {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publicKeyJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const kv = new Map(), orders = new Map();
  const SECRET = 'e2e_key_secret';
  const env = {
    ASSETS: { fetch: async (req) => { const a = await asset(new URL(req.url).pathname); return new Response(a.body, { status: a.status, headers: { 'content-type': a.type } }); } },
    ORDERS: { get: async (k) => (kv.has(k) ? JSON.parse(kv.get(k)) : null), put: async (k, v) => kv.set(k, v) },
  };
  if (payments) Object.assign(env, { PAYMENTS_LIVE: '1', RAZORPAY_KEY_ID: 'rzp_test_e2e', RAZORPAY_KEY_SECRET: SECRET, RAZORPAY_WEBHOOK_SECRET: 'e2e_wh', PASS_PRIVATE_KEY: JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey)) });
  let n = 0;
  const fetchImpl = async (url, init = {}) => {
    const path = url.replace('https://api.razorpay.com/v1', '');
    if (path === '/orders' && init.method === 'POST') { const o = { id: `order_E2E${++n}`, ...JSON.parse(init.body), status: 'created' }; orders.set(o.id, o); return Response.json(o); }
    const m = path.match(/^\/orders\/(.+)$/); if (m && orders.has(m[1])) return Response.json(orders.get(m[1]));
    const pm = path.match(/^\/payments\/(.+)$/); if (pm) { const o = [...orders.values()].find((x) => x.payment === pm[1]); return o ? Response.json({ id: pm[1], order_id: o.id, status: 'captured', amount: o.amount, currency: o.currency }) : new Response('{}', { status: 404 }); }
    return new Response('{}', { status: 404 });
  };
  const server = createServer(async (req, res) => {
    const url = `http://${req.headers.host}${req.url}`;
    // Test-only: what Razorpay's checkout does when the buyer pays (payment captured, order still "attempted").
    if (req.url.startsWith('/__test/pay?')) {
      const id = new URL(url).searchParams.get('order'); const o = orders.get(id);
      const pay = `pay_E2E${n}`; o.payment = pay; o.status = 'attempted';
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ razorpay_order_id: id, razorpay_payment_id: pay, razorpay_signature: createHmac('sha256', SECRET).update(`${id}|${pay}`).digest('hex') }));
    }
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const r = await route(new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body }), env, { fetchImpl, publicKeyJwk });
    const headers = {}; r.headers.forEach((v, k) => { headers[k] = v; });
    res.writeHead(r.status, headers);
    res.end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { base: `http://127.0.0.1:${server.address().port}`, orders, kv, publicKeyJwk, close: () => new Promise((ok) => server.close(ok)) };
}
