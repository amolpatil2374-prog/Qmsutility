// Entry point of the `qmsutility` Cloudflare Worker (see wrangler.jsonc).
// Static pages come from dist/ (env.ASSETS). Only /api/* and /blog/* reach this code.
// /blog/* is the Flow360 blog (built from blog/, copied into dist/blog/ at deploy). It is served on
// www.flow360.tech/blog/ through a route; any other host redirects there, so there is one canonical copy.
//
// Bindings and settings (all free tier):
//   DB     D1 database `qmstools`       accounts, sync, Pro plans, receipts       (required for accounts)
//   FILES  R2 bucket `qmstools-files`   encrypted Pro files                        (optional)
//   GOOGLE_CLIENT_ID (variable), GOOGLE_CLIENT_SECRET (secret)                    (required for sign-in)
//   PAYMENTS_LIVE "1" + Razorpay secrets + matching pass keys open worker/payments.js  (off until Razorpay is ready)
//   CONSULT_OPEN "1" + Razorpay secrets + ADMIN_EMAILS secret + a consultant in src/lib/consult.js open bookings
//   STORE_OPEN "1" + Razorpay key + STORE_FILES (R2 `qmstools-files`, keys store/<zip>) open worker/store.js
//   FILES_OPEN "1" lets every signed-in user use the vault during the launch; FILE_* limits in MB.
import * as auth from './auth.js';
import { handleAccount, dailyCleanup } from './account.js';
import { handle as handlePayments, PAYMENT_ROUTES } from './payments.js';
import { handleConsult } from './consult.js';
import { handleStore } from './store.js';
import { error } from './http.js';

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
};

function withHeaders(res) {
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!r.headers.has(k)) r.headers.set(k, v);
  return r;
}

export const BLOG_HOST = 'www.flow360.tech';

export async function blog(request, env) {
  const url = new URL(request.url);
  if (url.hostname !== BLOG_HOST || url.pathname === '/blog') {
    return Response.redirect(`https://${BLOG_HOST}/blog/${url.pathname.slice('/blog/'.length)}${url.search}`, 301);
  }
  if (!env.ASSETS) return new Response('Not found', { status: 404 });
  const res = await env.ASSETS.fetch(request);
  if (res.status !== 404) return res;
  const nf = await env.ASSETS.fetch(new Request(new URL('/blog/404', url)));
  return new Response(nf.status === 200 ? nf.body : 'Not found', { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

export async function route(request, env, opts = {}) {
  const url = new URL(request.url);
  const p = url.pathname;
  if (p === '/blog' || p.startsWith('/blog/')) return blog(request, env);
  if (!p.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
  if (p === '/api/auth/config') return auth.config(request, env);
  if (p === '/api/auth/google/start' && request.method === 'GET') return auth.start(request, env);
  if (p === '/api/auth/google/callback' && request.method === 'GET') return auth.callback(request, env, opts);
  if (p === '/api/auth/logout' && request.method === 'POST') return auth.logout(request, env);
  // payments.js answers 503 on every route but /api/pay/config until paymentsReady() is true.
  if (PAYMENT_ROUTES.includes(p)) return handlePayments(request, env, opts);
  // ISO consultation bookings: closed until consultReady() in consult.js is true (admin routes work before).
  if (p.startsWith('/api/consult/')) return handleConsult(request, env, opts);
  // Template store: closed until storeReady() in store.js is true.
  if (p.startsWith('/api/store/')) return handleStore(request, env, opts);
  return handleAccount(request, env, opts);
}

/**
 * One log line per API request, for error monitoring in Cloudflare Workers Logs (kept by Cloudflare
 * for up to 7 days). Automatic invocation logs are OFF in wrangler.jsonc, because they would record
 * request headers, the visitor's IP address and query strings (such as the Google sign-in code).
 * We log only: method, path (long ids masked), status, duration and, on failure, the error message.
 * No IP address, cookie, user id, email or request body. The privacy notice describes this.
 */
export function logLine(request, status, ms, err) {
  const path = new URL(request.url).pathname.replace(/\/[\w-]{16,}/g, '/:id');
  const line = { method: request.method, path, status, ms };
  if (err) line.error = String(err && err.message || err).slice(0, 200);
  return line;
}

export default {
  async fetch(request, env, ctx) {
    const t0 = Date.now();
    try {
      const res = await route(request, env);
      const line = logLine(request, res.status, Date.now() - t0);
      if (res.status >= 500) console.error(line); else console.log(line);
      return withHeaders(res);
    } catch (e) {
      console.error(logLine(request, 500, Date.now() - t0, e));
      return withHeaders(error(500, 'server', 'Something went wrong. Please try again.'));
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(dailyCleanup(env));
  },
};
