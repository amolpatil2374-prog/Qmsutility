// Small helpers shared by the Worker modules.
import { b64urlEncode, b64urlDecode } from '../src/lib/pro.js';

export { b64urlEncode, b64urlDecode };
export const enc = new TextEncoder();
export const dec = new TextDecoder();

// Bump when the privacy notice changes in a way that needs fresh consent.
export const POLICY_VERSION = '2026-12-09.2';
export const SESSION_DAYS = 30;
export const INACTIVE_DAYS = 365;

export const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
});
export const error = (status, code, message) => json({ error: code, message }, status);

export const randomToken = (n = 32) => b64urlEncode(crypto.getRandomValues(new Uint8Array(n)));
export const newId = (prefix) => `${prefix}_${randomToken(12)}`;

export async function sha256(text) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
  return b64urlEncode(d);
}

export async function hmac(secret, message) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64urlEncode(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message))));
}

export function safeEqual(a, b) {
  a = String(a || ''); b = String(b || '');
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export function parseCookies(request) {
  const out = {};
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

/** Set-Cookie value. Secure, SameSite=Lax, Path=/ always; HttpOnly unless readable is true. */
export function cookie(name, value, { maxAge, readable = false } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'Secure', 'SameSite=Lax'];
  if (!readable) parts.push('HttpOnly');
  if (maxAge !== undefined) parts.push(`Max-Age=${maxAge}`);
  return parts.join('; ');
}

/** State-changing requests must come from our own pages (CSRF defence on top of SameSite=Lax). */
export function sameOrigin(request) {
  const origin = request.headers.get('origin');
  return !!origin && origin === new URL(request.url).origin;
}

export const nowIso = (now = new Date()) => now.toISOString();
export const daysFrom = (now, days) => new Date(now.getTime() + days * 86400000).toISOString();

/** Only same-site paths are allowed as a post-sign-in destination. */
export function safeNext(next) {
  const s = String(next || '');
  return /^\/(?!\/)[\w\-./?=&%]*$/.test(s) && !s.includes('\\') ? s : '/account/';
}

export async function readJson(request, maxBytes = 2_000_000) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len > maxBytes) throw Object.assign(new Error('too large'), { status: 413 });
  const text = await request.text();
  if (text.length > maxBytes) throw Object.assign(new Error('too large'), { status: 413 });
  try { return JSON.parse(text || '{}'); } catch { throw Object.assign(new Error('bad json'), { status: 400 }); }
}
