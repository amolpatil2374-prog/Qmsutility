// QMS Tools Pro: plan catalogue, pass checking and branding settings.
// Runs in the browser and in Node tests. A Pro pass is issued by the payment Worker
// (worker/payments.js) only after it has verified the payment with the gateway; the browser
// checks the pass signature with the public key below. Nothing here talks to a server.
//
// Pass format: base64url(JSON payload) + "." + base64url(ECDSA P-256 / SHA-256 signature, raw r||s)
// Payload: { v: 1, plan: 'week'|'month'|'year'|'team', exp: 'YYYY-MM-DD', ref: short order reference, seats }

// Approved by Amol on 2026-12-08. Change prices only with his approval: the Worker reads the same table.
export const PLANS = [
  { id: 'week', name: '7-day pass', days: 7, inr: 49, usd: 2, seats: 1, blurb: 'One job, one report.' },
  { id: 'month', name: '30-day pass', days: 30, inr: 149, usd: 5, seats: 1, blurb: 'A PPAP or audit month.' },
  { id: 'year', name: '1-year pass', days: 365, inr: 999, usd: 29, seats: 1, blurb: 'Best value for one engineer.' },
  { id: 'team', name: 'Team, 5 people, 1 year', days: 365, inr: 3999, usd: 99, seats: 5, blurb: 'A quality department.' },
];
export const planById = (id) => PLANS.find((p) => p.id === id) || null;

// Rupee prices INCLUDE GST at 18% (Amol, 2026-12-09). GST part of an inclusive price, in rupees, 2 dp.
export const GST_RATE = 0.18;
export const gstIncluded = (inr) => Math.round((inr - inr / (1 + GST_RATE)) * 100) / 100;

// The one switch for the Pro paywall (Amol, 2026-12-12: "free until Razorpay is active").
//   'until-live' (default): every Pro feature is free until the Worker takes real payments, that is until
//                 /api/pay/config answers { live: true, mode: 'live' }. Test keys keep Pro free. Nothing
//                 else needs changing on go-live: adding the live Razorpay secrets turns the paywall on.
//   true:         always free, and the Worker refuses live keys (no taking money for something free).
//   false:        paywall on now, whatever the Worker says.
// Whether checkout is open is decided by the Worker only: the pricing page asks /api/pay/config.
export const PRO_FREE = 'until-live';
/** True while Pro may still be free (every setting but false). Kept for older imports. */
export const LAUNCH_FREE = PRO_FREE !== false;

/** Is Pro free right now, given the Worker's /api/pay/config answer (null when it could not be read)? */
export function freeNow(payConfig, setting = PRO_FREE) {
  if (setting === true) return true;
  if (setting === false) return false;
  return !(payConfig && payConfig.live === true && payConfig.mode === 'live');
}

const CONFIG_CACHE = 'qmstools.payconfig.v1';
/** Read /api/pay/config once per 10 minutes per tab. Unreachable means no one can pay, so Pro stays free. */
export async function payConfig(fetchImpl = globalThis.fetch, now = Date.now()) {
  try {
    const c = JSON.parse(globalThis.sessionStorage?.getItem(CONFIG_CACHE) || 'null');
    if (c && now - c.at < 600000) return c.cfg;
  } catch { /* no cache */ }
  try {
    const r = await fetchImpl('/api/pay/config', { headers: { accept: 'application/json' } });
    if (!r.ok) return null;
    const cfg = await r.json();
    try { globalThis.sessionStorage?.setItem(CONFIG_CACHE, JSON.stringify({ at: now, cfg })); } catch { /* ignore */ }
    return cfg;
  } catch { return null; }
}

// Public half of the pass-signing key (JWK). Filled in when Amol generates the key pair with
// `node scripts/make-pass-keys.mjs`; the private half is stored only as a Cloudflare secret.
export const PASS_PUBLIC_KEY = { kty: 'EC', crv: 'P-256', x: '-DrstHpajypJ5cDcn5P0bBLTGkdwRqYKmfXGWlKHxMQ', y: 'qE_7WhnXME0WDS_YVeMa6bVlVf0hua0-7McgfIqsutc' };

export const PASS_KEY = 'qmstools.pro.v1';
export const BRAND_KEY = 'qmstools.brand.v1';

// ---------- base64url ----------
export function b64urlEncode(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64urlDecode(str) {
  const s = String(str).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

const ALG = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGN = { name: 'ECDSA', hash: 'SHA-256' };

/** Check a pass. Returns { ok, plan, exp, ref, seats } or { ok: false, reason }. */
export async function verifyPass(token, publicKeyJwk = PASS_PUBLIC_KEY, now = new Date()) {
  if (!token || typeof token !== 'string') return { ok: false, reason: 'No pass entered.' };
  const parts = token.trim().split('.');
  if (parts.length !== 2) return { ok: false, reason: 'That is not a QMS Tools Pro pass.' };
  if (!publicKeyJwk) return { ok: false, reason: 'Passes cannot be checked yet: payments are not open.' };
  let payload, sig, body;
  try {
    body = b64urlDecode(parts[0]); sig = b64urlDecode(parts[1]);
    payload = JSON.parse(new TextDecoder().decode(body));
  } catch { return { ok: false, reason: 'That pass is damaged. Copy it again from your receipt page.' }; }
  let valid = false;
  try {
    const key = await crypto.subtle.importKey('jwk', publicKeyJwk, ALG, false, ['verify']);
    valid = await crypto.subtle.verify(SIGN, key, sig, body);
  } catch { valid = false; }
  if (!valid) return { ok: false, reason: 'That pass was not issued by QMS Tools.' };
  const plan = planById(payload.plan);
  if (payload.v !== 1 || !plan || !/^\d{4}-\d{2}-\d{2}$/.test(payload.exp)) return { ok: false, reason: 'That pass is for a plan this site does not know.' };
  const today = now.toISOString().slice(0, 10);
  if (payload.exp < today) return { ok: false, reason: `That pass expired on ${payload.exp}.`, expired: true, plan: plan.id, exp: payload.exp };
  return { ok: true, plan: plan.id, planName: plan.name, exp: payload.exp, ref: String(payload.ref || ''), seats: payload.seats || plan.seats };
}

/** Sign a pass (used by the Worker and by tests; needs the private key). */
export async function signPass(payload, privateKeyJwk) {
  const key = await crypto.subtle.importKey('jwk', privateKeyJwk, ALG, false, ['sign']);
  const body = new TextEncoder().encode(JSON.stringify(payload));
  const sig = new Uint8Array(await crypto.subtle.sign(SIGN, key, body));
  return `${b64urlEncode(body)}.${b64urlEncode(sig)}`;
}

/** Expiry date for a plan bought on `from` (inclusive of the purchase day). */
export function expiryFor(planId, from = new Date()) {
  const plan = planById(planId);
  if (!plan) throw new Error(`Unknown plan ${planId}`);
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + plan.days - 1);
  return d.toISOString().slice(0, 10);
}

// ---------- browser storage ----------
const store = () => { try { return globalThis.localStorage || null; } catch { return null; } };
const read = (k) => { try { return JSON.parse(store()?.getItem(k) || 'null'); } catch { return null; } };
const write = (k, v) => { try { store()?.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export const savedPass = () => read(PASS_KEY)?.pass || '';
export const savePass = (pass) => write(PASS_KEY, { pass: String(pass || '').trim(), saved: new Date().toISOString() });
export const forgetPass = () => { try { store()?.removeItem(PASS_KEY); } catch { /* ignore */ } };

/** Pro status for this browser: { active, via: 'pass'|'launch'|null, plan?, exp?, reason? } */
export async function proStatus({ token = savedPass(), publicKeyJwk = PASS_PUBLIC_KEY, now = new Date(), launchFree = LAUNCH_FREE } = {}) {
  if (token) {
    const v = await verifyPass(token, publicKeyJwk, now);
    if (v.ok) return { active: true, via: 'pass', ...v };
    if (launchFree) return { active: true, via: 'launch', passProblem: v.reason };
    return { active: false, via: null, reason: v.reason };
  }
  return launchFree ? { active: true, via: 'launch' } : { active: false, via: null };
}

// ---------- branding ----------
const s = (v, max = 80) => (v === null || v === undefined ? '' : String(v).trim().slice(0, max));
/** Clean branding settings: { company, site, docNo, rev, preparedBy, approvedBy, logo: { dataUrl, w, h } | null } */
export function cleanBrand(b) {
  if (!b || typeof b !== 'object') return null;
  const out = { company: s(b.company), site: s(b.site), docNo: s(b.docNo, 40), rev: s(b.rev, 20), preparedBy: s(b.preparedBy, 60), approvedBy: s(b.approvedBy, 60), logo: null };
  const l = b.logo;
  if (l && typeof l.dataUrl === 'string' && /^data:image\/png;base64,/.test(l.dataUrl) && l.dataUrl.length < 400000 && l.w > 0 && l.h > 0) out.logo = { dataUrl: l.dataUrl, w: Math.round(l.w), h: Math.round(l.h) };
  return out.company || out.logo ? out : null;
}
export const savedBrand = () => cleanBrand(read(BRAND_KEY));
export const saveBrand = (b) => { const c = cleanBrand(b); return c ? write(BRAND_KEY, c) : (forgetBrand(), true); };
export const forgetBrand = () => { try { store()?.removeItem(BRAND_KEY); } catch { /* ignore */ } };

/** Turn saved branding into what the Excel writer needs (logo as PNG bytes). */
export function brandForExport(b) {
  const c = cleanBrand(b);
  if (!c) return null;
  let logo = null;
  if (c.logo) logo = { png: b64Decode(c.logo.dataUrl.split(',')[1]), w: c.logo.w, h: c.logo.h };
  return { company: c.company, site: c.site, docNo: c.docNo, rev: c.rev, preparedBy: c.preparedBy, approvedBy: c.approvedBy, logo };
}
function b64Decode(b64) { const bin = atob(b64); return Uint8Array.from(bin, (ch) => ch.charCodeAt(0)); }
