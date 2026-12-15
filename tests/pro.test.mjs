import test from 'node:test';
import assert from 'node:assert/strict';
import { PLANS, verifyPass, signPass, expiryFor, proStatus, cleanBrand, brandForExport, b64urlEncode, b64urlDecode } from '../src/lib/pro.js';

const keys = async () => {
  const p = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return { pub: await crypto.subtle.exportKey('jwk', p.publicKey), priv: await crypto.subtle.exportKey('jwk', p.privateKey) };
};
const NOW = new Date('2026-12-08T10:00:00Z');

test('catalogue holds the prices Amol approved on 2026-12-08', () => {
  assert.deepEqual(PLANS.map((p) => [p.id, p.inr, p.usd, p.days, p.seats]), [
    ['week', 49, 2, 7, 1], ['month', 149, 5, 30, 1], ['year', 999, 29, 365, 1], ['team', 3999, 99, 365, 5]]);
});

test('expiry counts the purchase day', () => {
  assert.equal(expiryFor('week', NOW), '2026-12-14');
  assert.equal(expiryFor('month', NOW), '2027-01-06');
  assert.equal(expiryFor('year', NOW), '2027-12-07');
});

test('base64url round trip', () => {
  const b = Uint8Array.from([0, 250, 251, 252, 253, 254, 255, 62, 63]);
  assert.deepEqual(b64urlDecode(b64urlEncode(b)), b);
  assert.ok(!/[+/=]/.test(b64urlEncode(b)));
});

test('a signed pass verifies; tampering, a wrong key or expiry is refused', async () => {
  const k = await keys(), other = await keys();
  const pass = await signPass({ v: 1, plan: 'year', exp: '2027-12-07', ref: 'abc12345', seats: 1 }, k.priv);
  const ok = await verifyPass(pass, k.pub, NOW);
  assert.equal(ok.ok, true); assert.equal(ok.plan, 'year'); assert.equal(ok.exp, '2027-12-07');
  assert.equal((await verifyPass(pass, other.pub, NOW)).ok, false);
  const [body, sig] = pass.split('.');
  const forged = b64urlEncode(new TextEncoder().encode(JSON.stringify({ v: 1, plan: 'team', exp: '2099-01-01', ref: 'x', seats: 5 })));
  assert.equal((await verifyPass(`${forged}.${sig}`, k.pub, NOW)).ok, false);
  assert.equal((await verifyPass(`${body}.${sig}`, k.pub, new Date('2027-12-08T00:00:00Z'))).ok, false);
  assert.equal((await verifyPass('rubbish', k.pub, NOW)).ok, false);
  assert.equal((await verifyPass(pass, null, NOW)).ok, false);
});

test('Pro status: launch-free opens Pro; without it a valid pass is needed', async () => {
  const k = await keys();
  const pass = await signPass({ v: 1, plan: 'month', exp: '2027-01-06', ref: 'r', seats: 1 }, k.priv);
  assert.deepEqual(await proStatus({ token: '', launchFree: true, now: NOW }), { active: true, via: 'launch' });
  assert.equal((await proStatus({ token: '', launchFree: false, now: NOW })).active, false);
  const s = await proStatus({ token: pass, publicKeyJwk: k.pub, launchFree: false, now: NOW });
  assert.equal(s.active, true); assert.equal(s.via, 'pass');
});

test('branding is cleaned and the logo becomes PNG bytes', () => {
  assert.equal(cleanBrand({ company: '  ' }), null);
  const png = 'data:image/png;base64,' + Buffer.from([137, 80, 78, 71]).toString('base64');
  const b = cleanBrand({ company: 'Acme Castings Pvt Ltd', docNo: 'QF-07', logo: { dataUrl: png, w: 200, h: 80 }, evil: '<script>' });
  assert.equal(b.company, 'Acme Castings Pvt Ltd'); assert.equal(b.evil, undefined);
  assert.equal(cleanBrand({ company: 'A', logo: { dataUrl: 'javascript:alert(1)', w: 1, h: 1 } }).logo, null);
  const e = brandForExport(b);
  assert.deepEqual([...e.logo.png], [137, 80, 78, 71]);
});

import { freeNow, payConfig, PRO_FREE } from '../src/lib/pro.js';
test('Pro is free until the Worker takes live payments (PRO_FREE until-live)', () => {
  assert.equal(PRO_FREE, 'until-live');
  assert.equal(freeNow(null), true);                                   // config unreachable: nobody can pay
  assert.equal(freeNow({ live: false, mode: null }), true);            // payments off
  assert.equal(freeNow({ live: true, mode: 'test' }), true);           // Razorpay test keys
  assert.equal(freeNow({ live: true, mode: 'live' }), false);          // real payments: paywall on
  assert.equal(freeNow({ live: true, mode: 'live' }, true), true);     // forced free
  assert.equal(freeNow({ live: false }, false), false);                // forced paywall
});
test('payConfig reads /api/pay/config and treats failures as unknown', async () => {
  const ok = async () => ({ ok: true, json: async () => ({ live: true, mode: 'live' }) });
  assert.deepEqual(await payConfig(ok), { live: true, mode: 'live' });
  assert.equal(await payConfig(async () => ({ ok: false })), null);
  assert.equal(await payConfig(async () => { throw new Error('offline'); }), null);
});
test('rupee prices include 18% GST: the GST part of each price', async () => {
  const { gstIncluded, PLANS } = await import('../src/lib/pro.js');
  // ₹49 incl. 18% GST: base 49 / 1.18 = 41.53, GST 7.47. ₹999: base 846.61, GST 152.39.
  assert.equal(gstIncluded(49), 7.47);
  assert.equal(gstIncluded(999), 152.39);
  for (const p of PLANS) assert.ok(Math.abs(gstIncluded(p.inr) - p.inr * 0.18 / 1.18) < 0.006, p.id);
});
