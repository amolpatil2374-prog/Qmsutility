import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { makeD1, makeR2 } from './helpers/fakes.mjs';
import { route } from '../worker/index.js';
import { checkIdToken, sealState, openState } from '../worker/auth.js';
import { dailyCleanup } from '../worker/account.js';
import { POLICY_VERSION } from '../worker/http.js';
import { verifyPass } from '../src/lib/pro.js';

const ORIGIN = 'https://qmstools.flow360.tech';
const CLIENT = 'test-client.apps.googleusercontent.com';
const NOW = new Date('2026-12-08T10:00:00Z');
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const idToken = (claims) => `${b64u({ alg: 'RS256' })}.${b64u(claims)}.sig`;
const claims = (over = {}) => ({ iss: 'https://accounts.google.com', aud: CLIENT, sub: '1001', email: 'eng@example.com', email_verified: true, name: 'A Engineer', exp: Math.floor(NOW.getTime() / 1000) + 3600, ...over });

async function setup({ files = true, extraEnv = {} } = {}) {
  const env = { DB: makeD1(), GOOGLE_CLIENT_ID: CLIENT, GOOGLE_CLIENT_SECRET: 'shh', FILES_OPEN: '1', FILE_QUOTA_MB: '1', FILE_MAX_MB: '1', ...extraEnv };
  if (files) env.FILES = makeR2();
  let googleClaims = claims();
  const tokenCalls = [];
  const fetchImpl = async (url, init) => {
    if (url === 'https://oauth2.googleapis.com/token') {
      const body = new URLSearchParams(init.body);
      tokenCalls.push(Object.fromEntries(body));
      return Response.json({ id_token: idToken({ ...googleClaims, nonce: googleClaims.nonce ?? body.get('_nonce') }) });
    }
    return new Response('{}', { status: 404 });
  };
  const opts = { fetchImpl, now: () => NOW };
  const call = (path, { method = 'GET', body, cookie = '', origin = ORIGIN, headers = {} } = {}) => route(new Request(ORIGIN + path, {
    method, body: body === undefined ? undefined : (typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body)),
    headers: { ...(cookie ? { cookie } : {}), ...(origin && method !== 'GET' ? { origin } : {}), ...headers },
  }), env, opts);

  async function signIn(over = {}) {
    const s = await call('/api/auth/google/start?consent=1&next=/workspace/');
    assert.equal(s.status, 302);
    const loc = new URL(s.headers.get('location'));
    assert.equal(loc.origin + loc.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
    const oauthCookie = s.headers.get('set-cookie').split(';')[0];
    googleClaims = claims({ nonce: loc.searchParams.get('nonce'), ...over });
    const cb = await call(`/api/auth/google/callback?code=abc&state=${loc.searchParams.get('state')}`, { cookie: oauthCookie });
    return { cb, loc, cookie: (cb.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ') };
  }
  return { env, call, signIn, tokenCalls, opts };
}

test('ID token claims are checked: issuer, audience, expiry, nonce, verified email', () => {
  const ok = idToken(claims({ nonce: 'n1' }));
  assert.equal(checkIdToken(ok, { clientId: CLIENT, nonce: 'n1', now: NOW.getTime() }).sub, '1001');
  const bad = (over, why) => assert.throws(() => checkIdToken(idToken(claims({ nonce: 'n1', ...over })), { clientId: CLIENT, nonce: 'n1', now: NOW.getTime() }), new RegExp(why));
  bad({ iss: 'https://evil.example' }, 'issuer');
  bad({ aud: 'someone-else' }, 'audience');
  bad({ exp: Math.floor(NOW.getTime() / 1000) - 600 }, 'expired');
  bad({ nonce: 'other' }, 'nonce');
  bad({ email_verified: false }, 'verified');
  assert.throws(() => checkIdToken('nope', { clientId: CLIENT, nonce: 'n1' }), /malformed/);
});

test('sign-in state cookie is signed and expires', async () => {
  const env = { GOOGLE_CLIENT_SECRET: 'k' };
  const sealed = await sealState(env, { state: 's', exp: Date.now() + 1000 });
  assert.equal((await openState(env, sealed)).state, 's');
  assert.equal(await openState(env, sealed.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))), null, 'tampered');
  assert.equal(await openState({ GOOGLE_CLIENT_SECRET: 'other' }, sealed), null, 'other key');
  assert.equal(await openState(env, await sealState(env, { state: 's', exp: Date.now() - 1 })), null, 'expired');
});

test('accounts stay off until D1 and the Google client are configured', async () => {
  const r = await route(new Request(ORIGIN + '/api/auth/config'), {});
  assert.deepEqual(await r.json(), { enabled: false, policyVersion: POLICY_VERSION, files: false });
  assert.equal((await route(new Request(ORIGIN + '/api/auth/google/start?consent=1'), {})).status, 503);
  assert.equal((await route(new Request(ORIGIN + '/api/me'), {})).status, 503);
});

test('sign-in needs consent, PKCE and a matching state; creates one user and a hashed session', async () => {
  const t = await setup();
  const noConsent = await t.call('/api/auth/google/start');
  assert.match(noConsent.headers.get('location'), /\/account\/\?consent=needed/);

  const { cb, loc, cookie } = await t.signIn();
  assert.equal(loc.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(loc.searchParams.get('scope'), 'openid email profile');
  assert.equal(cb.status, 302);
  assert.equal(cb.headers.get('location'), '/workspace/');
  assert.match(cookie, /__Host-qt_sid=/);
  assert.match(cb.headers.getSetCookie().find((c) => c.startsWith('__Host-qt_sid')), /HttpOnly; Max-Age=2592000|HttpOnly/);
  assert.ok(t.tokenCalls[0].code_verifier.length >= 43, 'PKCE verifier sent to Google');

  const users = t.env.DB.rows('SELECT * FROM users');
  assert.equal(users.length, 1);
  assert.equal(users[0].consent_version, POLICY_VERSION);
  const token = cookie.match(/__Host-qt_sid=([^;]+)/)[1];
  const sessions = t.env.DB.rows('SELECT token_hash FROM sessions');
  assert.notEqual(sessions[0].token_hash, token, 'raw session token is never stored');

  const me = await (await t.call('/api/me', { cookie })).json();
  assert.equal(me.user.email, 'eng@example.com');
  assert.equal(me.pro.active, false);
  assert.equal(me.user.deleteAfter, '2027-12-08');

  // Same Google account again: still one user.
  await t.signIn();
  assert.equal(t.env.DB.rows('SELECT id FROM users').length, 1);

  // Wrong state is refused.
  const s = await t.call('/api/auth/google/start?consent=1');
  const bad = await t.call('/api/auth/google/callback?code=x&state=wrong', { cookie: s.headers.get('set-cookie').split(';')[0] });
  assert.match(bad.headers.get('location'), /signin=failed/);
  // Unverified email is refused.
  const unverified = await t.signIn({ sub: '2002', email_verified: false });
  assert.match(unverified.cb.headers.get('location'), /signin=failed/);
});

test('open redirect is blocked after sign-in', async () => {
  const t = await setup();
  const s = await t.call('/api/auth/google/start?consent=1&next=//evil.example/x');
  const st = await openState(t.env, s.headers.get('set-cookie').split(';')[0].split('=').slice(1).join('=').replace(/%3D/g, '='));
  assert.equal(st.next, '/account/');
});

test('writes need our own Origin; signed-out calls get 401', async () => {
  const t = await setup();
  const { cookie } = await t.signIn();
  assert.equal((await t.call('/api/me')).status, 401);
  assert.equal((await t.call('/api/sync/qmstools.brand.v1', { method: 'PUT', cookie, body: { data: '{}', baseRev: 0 }, origin: 'https://evil.example' })).status, 403);
  assert.equal((await t.call('/api/sync/qmstools.brand.v1', { method: 'PUT', cookie, body: { data: '{}', baseRev: 0 }, origin: null })).status, 403);
  assert.equal((await t.call('/api/auth/logout', { method: 'POST', cookie, origin: 'https://evil.example' })).status, 403);
});

test('sync: optimistic revisions, conflicts, whitelist and limits', async () => {
  const t = await setup();
  const { cookie } = await t.signIn();
  const put = (key, data, baseRev) => t.call(`/api/sync/${key}`, { method: 'PUT', cookie, body: { data, baseRev } });
  let r = await put('qmstools.brand.v1', '{"company":"Acme"}', 0);
  assert.deepEqual(await r.json(), { ok: true, rev: 1 });
  r = await put('qmstools.brand.v1', '{"company":"Acme 2"}', 0);
  assert.equal(r.status, 409);
  assert.equal((await r.json()).rev, 1);
  assert.equal((await (await put('qmstools.brand.v1', '{"company":"Acme 2"}', 1)).json()).rev, 2);
  const got = await (await t.call('/api/sync/qmstools.brand.v1', { cookie })).json();
  assert.equal(got.data, '{"company":"Acme 2"}');
  const list = await (await t.call('/api/sync', { cookie })).json();
  assert.deepEqual(list.docs.map((d) => [d.key, d.rev]), [['qmstools.brand.v1', 2]]);
  assert.equal((await put('qmstools.pro.v1', '{}', 0)).status, 404, 'Pro pass is not synced');
  assert.equal((await put('qmstools.brand.v1', 'not json', 2)).status, 400);
  assert.equal((await put('qmstools.workspace.v1', JSON.stringify({ x: 'a'.repeat(1_600_000) }), 0)).status, 413);
  assert.equal((await t.call('/api/sync/qmstools.brand.v1', { method: 'DELETE', cookie, body: { baseRev: 2 } })).status, 200);
  assert.equal((await t.call('/api/sync/qmstools.brand.v1', { cookie })).status, 404);

  // Turning sync off deletes synced data and refuses further sync.
  await put('qmstools.8d.v1', '{"title":"x"}', 0);
  assert.equal((await t.call('/api/account/sync', { method: 'POST', cookie, body: { enabled: false } })).status, 200);
  assert.equal(t.env.DB.rows('SELECT * FROM docs').length, 0);
  assert.equal((await t.call('/api/sync', { cookie })).status, 403);
});

test('sync and files need consent to the current notice', async () => {
  const t = await setup();
  const { cookie } = await t.signIn();
  t.env.DB.rows("UPDATE users SET consent_version = 'old' RETURNING id");
  assert.equal((await t.call('/api/sync', { cookie })).status, 403);
  assert.equal((await t.call('/api/files', { cookie })).status, 403);
  assert.equal((await t.call('/api/account/consent', { method: 'POST', cookie, body: { version: POLICY_VERSION } })).status, 200);
  assert.equal((await t.call('/api/sync', { cookie })).status, 200);
});

test('tools used are counted per month, with no inputs', async () => {
  const t = await setup();
  const { cookie } = await t.signIn();
  for (let i = 0; i < 3; i++) await t.call('/api/usage', { method: 'POST', cookie, body: { tool: 'cpk-calculator' } });
  await t.call('/api/usage', { method: 'POST', cookie, body: { tool: 'oee-calculator' } });
  assert.equal((await t.call('/api/usage', { method: 'POST', cookie, body: { tool: '<script>' } })).status, 400);
  const me = await (await t.call('/api/me', { cookie })).json();
  assert.deepEqual(me.usage.map((u) => [u.tool, u.count]).sort(), [['cpk-calculator', 3], ['oee-calculator', 1]]);
});

test('file vault: per-user isolation, quotas, download and delete', async () => {
  const t = await setup();
  const a = (await t.signIn()).cookie;
  const b = (await t.signIn({ sub: '2002', email: 'other@example.com' })).cookie;
  const meta = 'A'.repeat(40);
  const upload = (cookie, bytes) => t.call('/api/files', { method: 'POST', cookie, body: bytes, headers: { 'x-file-meta': meta, 'content-length': String(bytes.length) } });
  assert.equal((await upload(a, new Uint8Array(100))).status, 400, 'vault first');
  const vault = { salt: 'c2FsdHNhbHRzYWx0c2FsdA', iterations: 600000, wrapped: 'd3JhcHBlZHdyYXBwZWR3cmFwcGVk' };
  assert.equal((await t.call('/api/vault', { method: 'PUT', cookie: a, body: vault })).status, 200);
  assert.deepEqual(await (await t.call('/api/vault', { cookie: a })).json(), vault);
  const up = await (await upload(a, new Uint8Array(1000).fill(7))).json();
  assert.equal(up.bytes, 1000);
  assert.equal([...t.env.FILES.objects.keys()][0], `u/${t.env.DB.rows('SELECT id FROM users WHERE google_sub = ?', '1001')[0].id}/${up.id}`);
  const dl = await t.call(`/api/files/${up.id}`, { cookie: a });
  assert.equal((await dl.arrayBuffer()).byteLength, 1000);
  assert.equal((await t.call(`/api/files/${up.id}`, { cookie: b })).status, 404, 'another user cannot read it');
  assert.equal((await t.call(`/api/files/${up.id}`, { method: 'DELETE', cookie: b })).status, 404, 'or delete it');
  assert.equal((await (await t.call('/api/files', { cookie: b })).json()).files.length, 0);
  assert.equal((await upload(a, new Uint8Array(1024 * 1024 + 1))).status, 413, 'over the per-file limit');
  await upload(a, new Uint8Array(1024 * 1000));
  assert.equal((await upload(a, new Uint8Array(1024 * 100))).status, 413, 'over the quota');
  assert.equal((await t.call(`/api/files/${up.id}`, { method: 'DELETE', cookie: a })).status, 200);
  assert.equal(t.env.FILES.objects.size, 1);
});

test('file vault is Pro-only once the launch opening ends', async () => {
  const t = await setup({ extraEnv: { FILES_OPEN: '0' } });
  const { cookie } = await t.signIn();
  const r = await t.call('/api/vault', { method: 'PUT', cookie, body: { salt: 'c2FsdHNhbHRzYWx0c2FsdA', iterations: 600000, wrapped: 'd3JhcHBlZHdyYXBwZWR3cmFwcGVk' } });
  assert.equal(r.status, 403);
  const uid = t.env.DB.rows('SELECT id FROM users')[0].id;
  t.env.DB.rows("INSERT INTO entitlements (id, user_id, plan, starts, exp, seats, source, created_at) VALUES ('e1', ?, 'year', '2026-12-01', '2027-11-30', 1, 'manual', '2026-12-01') RETURNING id", uid);
  assert.equal((await t.call('/api/vault', { method: 'PUT', cookie, body: { salt: 'c2FsdHNhbHRzYWx0c2FsdA', iterations: 600000, wrapped: 'd3JhcHBlZHdyYXBwZWR3cmFwcGVk' } })).status, 200);
});

test('export and one-click delete: everything goes except anonymised receipts', async () => {
  const t = await setup();
  const { cookie } = await t.signIn();
  await t.call('/api/sync/qmstools.brand.v1', { method: 'PUT', cookie, body: { data: '{"company":"Acme"}', baseRev: 0 } });
  await t.call('/api/vault', { method: 'PUT', cookie, body: { salt: 'c2FsdHNhbHRzYWx0c2FsdA', iterations: 600000, wrapped: 'd3JhcHBlZHdyYXBwZWR3cmFwcGVk' } });
  await t.call('/api/files', { method: 'POST', cookie, body: new Uint8Array(64), headers: { 'x-file-meta': 'A'.repeat(40), 'content-length': '64' } });
  const uid = t.env.DB.rows('SELECT id FROM users')[0].id;
  t.env.DB.rows("INSERT INTO receipts (id, receipt_no, user_id, order_id, plan, currency, amount_minor, status, issued_at) VALUES ('r1', 'QT-1', ?, 'order_1', 'year', 'INR', 99900, 'paid', '2026-12-08') RETURNING id", uid);

  const ex = await t.call('/api/account/export', { cookie });
  assert.match(ex.headers.get('content-disposition'), /attachment/);
  const data = await ex.json();
  assert.equal(data.account.email, 'eng@example.com');
  assert.deepEqual(data.syncedData[0].value, { company: 'Acme' });
  assert.equal(data.receipts.length, 1);

  assert.equal((await t.call('/api/account/delete', { method: 'POST', cookie, body: { confirm: 'yes' } })).status, 400);
  const del = await t.call('/api/account/delete', { method: 'POST', cookie, body: { confirm: 'DELETE' } });
  assert.equal(del.status, 200);
  for (const table of ['users', 'sessions', 'docs', 'usage', 'files', 'vault', 'entitlements']) assert.equal(t.env.DB.rows(`SELECT * FROM ${table}`).length, 0, table);
  assert.equal(t.env.FILES.objects.size, 0);
  const rc = t.env.DB.rows('SELECT * FROM receipts');
  assert.equal(rc.length, 1); assert.equal(rc[0].user_id, null);
  // Security log kept one year (DPDP Rules 2025, rule 8(3)); it holds no name or email, and the id
  // no longer matches any user row.
  const logRows = t.env.DB.rows('SELECT * FROM security_log');
  assert.ok(logRows.some((r) => r.user_id === uid && r.event === 'account_deleted'));
  assert.ok(!JSON.stringify(logRows).includes('eng@example.com'), 'no email in the security log');
  assert.equal(t.env.DB.rows('SELECT * FROM users WHERE id = ?', uid).length, 0);
  assert.equal((await t.call('/api/me', { cookie })).status, 401);
});

test('daily clean-up deletes accounts unused for 12 months, unless Pro is active', async () => {
  const t = await setup();
  await t.signIn();
  await t.signIn({ sub: '2002', email: 'pro@example.com' });
  await t.signIn({ sub: '3003', email: 'recent@example.com' });
  t.env.DB.rows("UPDATE users SET last_seen_at = '2025-11-01T00:00:00.000Z' WHERE google_sub IN ('1001', '2002') RETURNING id");
  const pro = t.env.DB.rows("SELECT id FROM users WHERE google_sub = '2002'")[0].id;
  t.env.DB.rows("INSERT INTO entitlements (id, user_id, plan, starts, exp, seats, source, created_at) VALUES ('e1', ?, 'year', '2026-01-01', '2026-12-31', 1, 'razorpay', '2026-01-01') RETURNING id", pro);
  const r = await dailyCleanup(t.env, NOW);
  assert.equal(r.deleted, 1);
  assert.deepEqual(t.env.DB.rows('SELECT email FROM users ORDER BY email').map((u) => u.email), ['pro@example.com', 'recent@example.com']);
});

// Payments wired to accounts (Razorpay stays off unless PAYMENTS_LIVE is "1").
const SECRET = 'rzp_secret';
const ref = (secret, msg) => createHmac('sha256', secret).update(msg).digest('hex');

test('payments are off by default', async () => {
  const t = await setup();
  assert.equal((await t.call('/api/order', { method: 'POST', body: { plan: 'year', currency: 'INR' } })).status, 503);
});

test('a verified payment unlocks Pro on the account, with a receipt and a pass', async () => {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const t = await setup({ extraEnv: { PAYMENTS_LIVE: '1', RAZORPAY_KEY_ID: 'rzp_test_acc', RAZORPAY_KEY_SECRET: SECRET, RAZORPAY_WEBHOOK_SECRET: 'wh', PASS_PRIVATE_KEY: JSON.stringify(await crypto.subtle.exportKey('jwk', keys.privateKey)) } });
  t.opts.publicKeyJwk = await crypto.subtle.exportKey('jwk', keys.publicKey);
  const orders = new Map();
  const google = t.opts.fetchImpl;
  t.opts.fetchImpl = async (url, init = {}) => {
    if (url.startsWith('https://api.razorpay.com/v1')) {
      const path = url.slice('https://api.razorpay.com/v1'.length);
      if (path === '/orders') { const o = { id: 'order_ACC1', ...JSON.parse(init.body), status: 'created' }; orders.set(o.id, o); return Response.json(o); }
      return Response.json(orders.get(path.split('/')[2]));
    }
    return google(url, init);
  };
  assert.equal((await t.call('/api/order', { method: 'POST', body: { plan: 'year', currency: 'INR' } })).status, 401, 'sign in to buy');
  const { cookie } = await t.signIn();
  const o = await (await t.call('/api/order', { method: 'POST', cookie, body: { plan: 'year', currency: 'INR' } })).json();
  const uid = t.env.DB.rows('SELECT id FROM users')[0].id;
  assert.equal(orders.get(o.orderId).notes.user, uid, 'order carries the account id, set by the server');
  orders.get(o.orderId).status = 'paid';
  const v = { razorpay_order_id: o.orderId, razorpay_payment_id: 'pay_1', razorpay_signature: ref(SECRET, `${o.orderId}|pay_1`) };
  assert.equal((await t.call('/api/verify', { method: 'POST', cookie, body: v })).status, 200);
  assert.equal((await t.call('/api/verify', { method: 'POST', cookie, body: v })).status, 200, 'idempotent');
  assert.equal(t.env.DB.rows('SELECT * FROM entitlements').length, 1);
  const me = await (await t.call('/api/me', { cookie })).json();
  assert.equal(me.pro.active, true);
  assert.equal(me.pro.exp, '2027-12-07');
  assert.equal(me.receipts.length, 1);
  assert.equal(me.receipts[0].amount_minor, 99900);
  assert.match(me.receipts[0].receipt_no, /^QT-20261208-/);
  const check = await verifyPass(me.pro.pass, await crypto.subtle.exportKey('jwk', keys.publicKey), NOW);
  assert.equal(check.ok, true);
  assert.equal(check.plan, 'year');
});

test('request log lines hold no personal data', async () => {
  const { logLine } = await import('../worker/index.js');
  const req = new Request('https://qmstools.flow360.tech/api/auth/google/callback?code=4/secret-code&state=abc', { headers: { cookie: '__Host-qt_sid=tok', 'cf-connecting-ip': '203.0.113.9' } });
  const line = logLine(req, 302, 12);
  assert.deepEqual(line, { method: 'GET', path: '/api/auth/google/callback', status: 302, ms: 12 });
  assert.equal(logLine(new Request('https://x.test/api/files/f_abcdefghijklmnopqrst'), 200, 1).path, '/api/files/:id');
  const text = JSON.stringify(logLine(req, 500, 3, new Error('boom')));
  for (const secret of ['secret-code', 'tok', '203.0.113.9']) assert.ok(!text.includes(secret), secret);
  const cfg = JSON.parse(readFileSync('wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  assert.equal(cfg.observability.logs.invocation_logs, false, 'automatic invocation logs (headers, IPs) stay off');
});
