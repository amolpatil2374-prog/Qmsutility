// Google sign-in (OpenID Connect authorization-code flow with PKCE) and sessions.
//
// GET  /api/auth/config            -> { enabled, policyVersion }
// GET  /api/auth/google/start      ?consent=1&next=/path  -> redirect to Google
// GET  /api/auth/google/callback   ?code&state            -> creates the session, redirect to next
// POST /api/auth/logout                                     -> ends this session
//
// The ID token comes straight from Google's token endpoint over TLS, so its signature check is
// optional (OpenID Connect Core 1.0, section 3.1.3.7, point 6); we still check iss, aud, exp,
// nonce and email_verified. Sessions: random 256-bit token in an HttpOnly, Secure, SameSite=Lax
// cookie; only its SHA-256 is stored in D1. A readable "qt_in=1" cookie only tells our pages that
// a session exists, so signed-out visitors never call the API.
import {
  json, error, randomToken, newId, sha256, hmac, safeEqual, parseCookies, cookie, sameOrigin,
  nowIso, daysFrom, safeNext, b64urlEncode, b64urlDecode, enc, dec, POLICY_VERSION, SESSION_DAYS,
} from './http.js';

export const SESSION_COOKIE = '__Host-qt_sid';
export const HINT_COOKIE = 'qt_in';
export const OAUTH_COOKIE = '__Host-qt_oauth';
const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

export const accountsEnabled = (env) => !!(env.DB && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
const redirectUri = (request) => `${new URL(request.url).origin}/api/auth/google/callback`;
const stateKey = (env) => `oauth-state:${env.GOOGLE_CLIENT_SECRET}`;

async function pkceChallenge(verifier) {
  return b64urlEncode(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(verifier))));
}

/** Signed, 10-minute cookie holding state, nonce, PKCE verifier, consent flag and destination. */
export async function sealState(env, data) {
  const body = b64urlEncode(enc.encode(JSON.stringify(data)));
  return `${body}.${await hmac(stateKey(env), body)}`;
}
export async function openState(env, value, now = Date.now()) {
  const [body, sig] = String(value || '').split('.');
  if (!body || !sig || !safeEqual(await hmac(stateKey(env), body), sig)) return null;
  let data; try { data = JSON.parse(dec.decode(b64urlDecode(body))); } catch { return null; }
  return data && data.exp > now ? data : null;
}

/** Checks the claims of a Google ID token. Returns the claims or throws with a reason. */
export function checkIdToken(idToken, { clientId, nonce, now = Date.now() }) {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) throw new Error('malformed id_token');
  let c; try { c = JSON.parse(dec.decode(b64urlDecode(parts[1]))); } catch { throw new Error('unreadable id_token'); }
  if (!ISSUERS.includes(c.iss)) throw new Error('wrong issuer');
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.includes(clientId)) throw new Error('wrong audience');
  if (!(c.exp * 1000 > now - 60_000)) throw new Error('expired id_token');
  if (!nonce || c.nonce !== nonce) throw new Error('nonce mismatch');
  if (!c.sub) throw new Error('no subject');
  if (!c.email || c.email_verified !== true) throw new Error('email not verified');
  return c;
}

export async function start(request, env) {
  if (!accountsEnabled(env)) return error(503, 'accounts_off', 'Accounts are not switched on yet.');
  const url = new URL(request.url);
  if (url.searchParams.get('consent') !== '1') return Response.redirect(`${url.origin}/account/?consent=needed`, 302);
  const state = randomToken(16), nonce = randomToken(16), verifier = randomToken(32);
  const sealed = await sealState(env, { state, nonce, verifier, next: safeNext(url.searchParams.get('next')), consent: POLICY_VERSION, exp: Date.now() + 600_000 });
  const q = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(request), response_type: 'code', scope: 'openid email profile',
    state, nonce, code_challenge: await pkceChallenge(verifier), code_challenge_method: 'S256', prompt: 'select_account',
  });
  return new Response(null, { status: 302, headers: { location: `${GOOGLE_AUTH}?${q}`, 'set-cookie': cookie(OAUTH_COOKIE, sealed, { maxAge: 600 }), 'cache-control': 'no-store' } });
}

export async function callback(request, env, { fetchImpl = fetch, now = () => new Date() } = {}) {
  if (!accountsEnabled(env)) return error(503, 'accounts_off', 'Accounts are not switched on yet.');
  const url = new URL(request.url);
  const fail = (why) => new Response(null, { status: 302, headers: { location: `/account/?signin=failed&why=${encodeURIComponent(why)}`, 'set-cookie': cookie(OAUTH_COOKIE, '', { maxAge: 0 }), 'cache-control': 'no-store' } });
  if (url.searchParams.get('error')) return fail('cancelled');
  const st = await openState(env, parseCookies(request)[OAUTH_COOKIE]);
  if (!st || !safeEqual(st.state, url.searchParams.get('state'))) return fail('expired');
  const code = url.searchParams.get('code');
  if (!code) return fail('nocode');

  let claims;
  try {
    const res = await fetchImpl(GOOGLE_TOKEN, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: redirectUri(request), grant_type: 'authorization_code', code_verifier: st.verifier }),
    });
    if (!res.ok) return fail('token');
    const tok = await res.json();
    claims = checkIdToken(tok.id_token, { clientId: env.GOOGLE_CLIENT_ID, nonce: st.nonce, now: now().getTime() });
  } catch { return fail('token'); }

  const t = nowIso(now());
  const email = String(claims.email).slice(0, 200), name = String(claims.name || '').slice(0, 120);
  let user = await env.DB.prepare('SELECT id FROM users WHERE google_sub = ?').bind(claims.sub).first();
  if (!user) {
    user = { id: newId('u') };
    await env.DB.prepare('INSERT INTO users (id, google_sub, email, name, created_at, last_seen_at, consent_at, consent_version, sync_enabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)')
      .bind(user.id, claims.sub, email, name, t, t, t, st.consent).run();
    await log(env, user.id, 'account_created');
  } else {
    await env.DB.prepare('UPDATE users SET email = ?, name = ?, last_seen_at = ?, consent_at = ?, consent_version = ? WHERE id = ?')
      .bind(email, name, t, t, st.consent, user.id).run();
  }
  const token = randomToken(32);
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256(token), user.id, t, daysFrom(now(), SESSION_DAYS)).run();
  await log(env, user.id, 'sign_in');
  const h = new Headers({ location: st.next, 'cache-control': 'no-store' });
  h.append('set-cookie', cookie(SESSION_COOKIE, token, { maxAge: SESSION_DAYS * 86400 }));
  h.append('set-cookie', cookie(HINT_COOKIE, '1', { maxAge: SESSION_DAYS * 86400, readable: true }));
  h.append('set-cookie', cookie(OAUTH_COOKIE, '', { maxAge: 0 }));
  return new Response(null, { status: 302, headers: h });
}

export function clearCookies(headers = new Headers()) {
  headers.append('set-cookie', cookie(SESSION_COOKIE, '', { maxAge: 0 }));
  headers.append('set-cookie', cookie(HINT_COOKIE, '', { maxAge: 0, readable: true }));
  return headers;
}

/** The signed-in user for this request, or null. Touches last_seen_at at most once a day. */
export async function currentUser(request, env, now = new Date()) {
  if (!env.DB) return null;
  const token = parseCookies(request)[SESSION_COOKIE];
  if (!token || token.length < 20) return null;
  const hash = await sha256(token);
  const row = await env.DB.prepare(`SELECT u.*, s.expires_at AS session_expires, s.token_hash AS session_hash
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).bind(hash).first();
  if (!row) return null;
  const t = nowIso(now);
  if (row.session_expires <= t) { await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash).run(); return null; }
  if (String(row.last_seen_at).slice(0, 10) !== t.slice(0, 10)) {
    const updates = [env.DB.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').bind(t, row.id)];
    // Sliding sessions: extend when less than half the lifetime is left.
    if (row.session_expires < daysFrom(now, SESSION_DAYS / 2)) updates.push(env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').bind(daysFrom(now, SESSION_DAYS), hash));
    await env.DB.batch(updates);
    row.last_seen_at = t;
  }
  return row;
}

export async function logout(request, env) {
  if (!sameOrigin(request)) return error(403, 'bad_origin', 'Request blocked.');
  const token = parseCookies(request)[SESSION_COOKIE];
  if (token && env.DB) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  return new Response(JSON.stringify({ ok: true }), { headers: clearCookies(new Headers({ 'content-type': 'application/json', 'cache-control': 'no-store' })) });
}

export const config = (request, env) => json({ enabled: accountsEnabled(env), policyVersion: POLICY_VERSION, files: !!env.FILES });

/** Security log (kept 1 year, then deleted by the daily job): sign-ins, deletions, vault changes. */
export async function log(env, userId, event) {
  try { await env.DB.prepare('INSERT INTO security_log (at, user_id, event) VALUES (?, ?, ?)').bind(nowIso(), userId, event).run(); } catch { /* never block the user on logging */ }
}
