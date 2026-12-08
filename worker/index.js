// Entry point of the `qmsutility` Cloudflare Worker (see wrangler.jsonc).
// Static pages come from dist/ (env.ASSETS). Only /api/* reaches this code.
//
// Bindings and settings (all free tier):
//   DB     D1 database `qmstools`       accounts, sync, Pro plans, receipts       (required for accounts)
//   FILES  R2 bucket `qmstools-files`   encrypted Pro files                        (optional)
//   GOOGLE_CLIENT_ID (variable), GOOGLE_CLIENT_SECRET (secret)                    (required for sign-in)
//   PAYMENTS_LIVE "1" mounts the Razorpay routes in worker/payments.js            (off until Razorpay is ready)
//   FILES_OPEN "1" lets every signed-in user use the vault during the launch; FILE_* limits in MB.
import * as auth from './auth.js';
import { handleAccount, dailyCleanup } from './account.js';
import { handle as handlePayments, PAYMENT_ROUTES } from './payments.js';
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

export async function route(request, env, opts = {}) {
  const url = new URL(request.url);
  const p = url.pathname;
  if (!p.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
  if (p === '/api/auth/config') return auth.config(request, env);
  if (p === '/api/auth/google/start' && request.method === 'GET') return auth.start(request, env);
  if (p === '/api/auth/google/callback' && request.method === 'GET') return auth.callback(request, env, opts);
  if (p === '/api/auth/logout' && request.method === 'POST') return auth.logout(request, env);
  if (PAYMENT_ROUTES.includes(p)) {
    if (env.PAYMENTS_LIVE !== '1') return error(503, 'payments_off', 'Payments are not open yet. Pro is free during the launch.');
    return handlePayments(request, env, opts);
  }
  return handleAccount(request, env, opts);
}

export default {
  async fetch(request, env, ctx) {
    try { return withHeaders(await route(request, env)); }
    catch { return withHeaders(error(500, 'server', 'Something went wrong. Please try again.')); }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(dailyCleanup(env));
  },
};
