import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { makeD1 } from './helpers/fakes.mjs';
import { route } from '../worker/index.js';
import { dailyCleanup } from '../worker/account.js';
import { consultReady, checkConsultOrder, ensureSchema, ensureSlots, emailHash } from '../worker/consult.js';
import { readFileSync } from 'node:fs';
import { CONSULT_SCHEMA } from '../worker/consult-schema.js';
import {
  CONSULT, priceForHours, consecutive, gstinValid, cinValid, udyamValid, normCompany, checkCompany, freeKeys, istToUtc, utcToIst, fmtIst, expandPattern, cancelOutcome, bookable, checkRequest, icsFor, googleCalendarUrl, cleanMeetLink, consultantsReady,
} from '../src/lib/consult.js';

const ORIGIN = 'https://qmstools.flow360.tech';
const CLIENT = 'test-client.apps.googleusercontent.com';
const SECRET = 'rzp_secret', WH = 'wh_secret';
const PEOPLE = [{ name: 'Test Consultant', qualifications: ['Test qualification'] }];
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

// ---------- pure helpers ----------

test('IST conversion: 10:00 IST is 04:30 UTC, and back', () => {
  assert.equal(istToUtc('2026-12-15', '10:00'), '2026-12-15T04:30:00.000Z');
  assert.equal(istToUtc('2026-12-15', '03:00'), '2026-12-14T21:30:00.000Z');
  assert.deepEqual(utcToIst('2026-12-14T21:30:00.000Z'), { date: '2026-12-15', time: '03:00' });
  assert.equal(fmtIst('2026-12-15T04:30:00.000Z'), 'Tue 15 Dec 2026, 10:00 IST');
  assert.equal(istToUtc('2026-02-31', '10:00'), null);
  assert.equal(istToUtc('2026-12-15', '25:00'), null);
});

test('weekly pattern: weekdays only, every listed time, sorted', () => {
  // 14 Dec 2026 is a Monday; 20 Dec is a Sunday.
  const s = expandPattern({ from: '2026-12-14', to: '2026-12-20', weekdays: [1, 2, 3, 4, 5], times: ['15:00', '10:00', '10:00'] });
  assert.equal(s.length, 10);
  assert.equal(s[0], '2026-12-14T04:30:00.000Z');
  assert.equal(s.at(-1), '2026-12-18T09:30:00.000Z');
  assert.deepEqual(expandPattern({ from: '2026-12-20', to: '2026-12-14', times: ['10:00'] }), []);
  assert.equal(expandPattern({ from: '2026-12-01', to: '2027-03-01', weekdays: [0, 1, 2, 3, 4, 5, 6], times: ['09:00', '10:00', '11:00'] }, 50).length, 50);
});

test('cancellation rule: full refund 24 h or more before, none later, nothing once started', () => {
  const start = '2026-12-15T04:30:00.000Z';
  assert.equal(cancelOutcome(start, new Date('2026-12-14T04:30:00.000Z')), 'full_refund');
  assert.equal(cancelOutcome(start, new Date('2026-12-14T04:31:00.000Z')), 'no_refund');
  assert.equal(cancelOutcome(start, new Date('2026-12-15T04:30:00.000Z')), 'too_late');
  assert.equal(bookable(start, new Date('2026-12-15T01:30:00.000Z')), true);
  assert.equal(bookable(start, new Date('2026-12-15T01:31:00.000Z')), false);
});

test('booking form, meeting links, calendar files', () => {
  assert.equal(checkRequest({ topic: 'Nope', details: 'long enough text' }).ok, false);
  assert.equal(checkRequest({ topic: 'IATF 16949', details: 'short' }).ok, false);
  assert.equal(checkRequest({ topic: 'IATF 16949', details: 'x'.repeat(1001) }).ok, false);
  assert.deepEqual(checkRequest({ topic: 'IATF 16949', details: '  Help with our control plan  ' }), { ok: true, topic: 'IATF 16949', details: 'Help with our control plan' });
  assert.equal(cleanMeetLink('https://meet.google.com/abc-defg-hij'), 'https://meet.google.com/abc-defg-hij');
  assert.equal(cleanMeetLink('http://meet.google.com/abc'), null);
  assert.equal(cleanMeetLink('https://evil.example/meet.google.com'), null);
  assert.equal(cleanMeetLink('javascript:alert(1)'), null);
  assert.equal(cleanMeetLink(''), '');
  const ics = icsFor({ id: 'b_1', startsAt: '2026-12-15T04:30:00.000Z', title: 'ISO consultation', description: 'a, b; c\nd' }, new Date('2026-12-09T00:00:00Z'));
  assert.match(ics, /DTSTART:20261215T043000Z\r\nDTEND:20261215T053000Z/);
  assert.match(ics, /DESCRIPTION:a\\, b\\; c\\nd/);
  const g = new URL(googleCalendarUrl({ startsAt: '2026-12-15T04:30:00.000Z', title: 'T', guest: 'x@example.com' }));
  assert.equal(g.searchParams.get('dates'), '20261215T043000Z/20261215T053000Z');
  assert.equal(g.searchParams.get('add'), 'x@example.com');
  assert.equal(consultantsReady([]), false);
  assert.equal(consultantsReady([{ name: 'A', qualifications: [] }]), false);
  assert.equal(consultantsReady(PEOPLE), true);
  const run = [{ id: 'a', startsAt: '2026-12-14T04:30:00.000Z' }, { id: 'b', startsAt: '2026-12-14T05:30:00.000Z' }, { id: 'c', startsAt: '2026-12-14T07:30:00.000Z' }];
  assert.deepEqual(consecutive(run, 'a', 2).map((x) => x.id), ['a', 'b']);
  assert.equal(consecutive(run, 'a', 3), null, 'gap at 06:30');
  assert.equal(consecutive(run, 'b', 1).length, 1);
  assert.equal(consecutive(run, 'z', 1), null);
});

test('the shown price and the charged price come from one catalogue', () => {
  assert.equal(CONSULT.inr, 500);
  assert.equal(CONSULT.listInr, 2000);
  assert.equal(CONSULT.minutes, 60);
  assert.equal(CONSULT.maxHours, 3);
  assert.deepEqual([1, 2, 3].map((h) => priceForHours(h)), [500, 1000, 1500]);
  assert.equal(priceForHours(4), null);
  assert.equal(priceForHours(1.5), null);
  assert.equal(priceForHours(0), null);
  const order = { id: 'order_1', amount: 50000, currency: 'INR', status: 'paid', notes: { kind: 'consult', booking: 'b_x1', hours: 1 } };
  assert.equal(checkConsultOrder({ ...order, amount: 50000, notes: { ...order.notes, hours: 2, free: 1 } }).ok, true, '2 hours, first free');
  assert.deepEqual(checkConsultOrder(order), { ok: true, bookingId: 'b_x1', hours: 1 });
  assert.equal(checkConsultOrder({ ...order, amount: 100000, notes: { ...order.notes, hours: 2 } }).ok, true);
  assert.equal(checkConsultOrder({ ...order, notes: { ...order.notes, hours: 2 } }).ok, false, '1 hour paid, 2 claimed');
  assert.equal(checkConsultOrder({ ...order, amount: 200000, notes: { ...order.notes, hours: 4 } }).ok, false);
  assert.equal(checkConsultOrder({ ...order, amount: 100 }).ok, false);
  assert.equal(checkConsultOrder({ ...order, currency: 'USD' }).ok, false);
  assert.equal(checkConsultOrder({ ...order, status: 'attempted' }).ok, false);
  assert.equal(checkConsultOrder({ ...order, status: 'attempted' }, { status: 'captured', order_id: 'order_1', amount: 50000, currency: 'INR' }).ok, true);
  assert.equal(checkConsultOrder({ ...order, notes: { plan: 'year' } }).ok, false);
});

test('bookings stay closed until every piece is in place', () => {
  const full = { CONSULT_OPEN: '1', RAZORPAY_KEY_ID: 'rzp_test_1', RAZORPAY_KEY_SECRET: 's', RAZORPAY_WEBHOOK_SECRET: 'w', DB: {}, GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's', ADMIN_EMAILS: 'a@example.com' };
  assert.deepEqual(consultReady(full), { ready: true, payments: true, missing: [], mode: 'test' });
  assert.deepEqual(consultReady({ ...full, CONSULT_OPEN: '0' }), { ready: false, payments: false, missing: ['CONSULT_OPEN'], mode: null });
  assert.deepEqual(consultReady({ ...full, ADMIN_EMAILS: ' ' }).missing, ['ADMIN_EMAILS']);
  assert.deepEqual(consultReady({ ...full, GOOGLE_CLIENT_SECRET: '' }).missing, ['ACCOUNTS']);
  // Without Razorpay: open for the free first hour only.
  const noPay = consultReady({ ...full, RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '', RAZORPAY_WEBHOOK_SECRET: '' });
  assert.equal(noPay.ready, true);
  assert.equal(noPay.payments, false);
  assert.equal(noPay.mode, null);
  assert.deepEqual(consultReady({ ...full, RAZORPAY_KEY_ID: 'nope' }), { ready: true, payments: false, missing: ['RAZORPAY_KEY_ID_FORMAT'], mode: null });
});

// ---------- Worker flow ----------

async function setup({ now = new Date('2026-12-10T04:30:00.000Z'), extra = {} } = {}) {
  const env = {
    DB: makeD1(), GOOGLE_CLIENT_ID: CLIENT, GOOGLE_CLIENT_SECRET: 'shh', CONSULT_OPEN: '1', ADMIN_EMAILS: 'Owner@Example.com', CONSULT_AUTOFILL: '0',
    RAZORPAY_KEY_ID: 'rzp_test_abc', RAZORPAY_KEY_SECRET: SECRET, RAZORPAY_WEBHOOK_SECRET: WH, ...extra,
  };
  const clock = { now };
  const orders = new Map();
  let n = 0, googleClaims = null;
  const fetchImpl = async (url, init = {}) => {
    if (url === 'https://oauth2.googleapis.com/token') return Response.json({ id_token: `${b64u({ alg: 'RS256' })}.${b64u(googleClaims)}.sig` });
    const path = url.replace('https://api.razorpay.com/v1', '');
    if (path === '/orders' && init.method === 'POST') { const o = { id: `order_T${++n}`, ...JSON.parse(init.body), status: 'created' }; orders.set(o.id, o); return Response.json(o); }
    const m = path.match(/^\/orders\/(.+)$/); if (m && orders.has(m[1])) return Response.json(orders.get(m[1]));
    const pm = path.match(/^\/payments\/(.+)$/);
    if (pm) { const o = [...orders.values()].find((x) => x.payment === pm[1]); return o ? Response.json({ id: pm[1], order_id: o.id, status: 'captured', amount: o.amount, currency: o.currency }) : new Response('{}', { status: 404 }); }
    return new Response('{}', { status: 404 });
  };
  const opts = { fetchImpl, now: () => clock.now };
  const call = (path, { method = 'GET', body, cookie = '', origin = ORIGIN, headers = {} } = {}) => route(new Request(ORIGIN + path, {
    method, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
    headers: { ...(cookie ? { cookie } : {}), ...(origin && method !== 'GET' ? { origin } : {}), ...headers },
  }), env, opts);
  let sub = 100;
  async function signIn(email) {
    const s = await call('/api/auth/google/start?consent=1&next=/iso-consultant/');
    const loc = new URL(s.headers.get('location'));
    googleClaims = { iss: 'https://accounts.google.com', aud: CLIENT, sub: String(++sub), email, email_verified: true, name: email.split('@')[0], exp: Math.floor(clock.now.getTime() / 1000) + 3600, nonce: loc.searchParams.get('nonce') };
    const cb = await call(`/api/auth/google/callback?code=abc&state=${loc.searchParams.get('state')}`, { cookie: s.headers.get('set-cookie').split(';')[0] });
    return (cb.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
  }
  /** What Razorpay checkout does when the buyer pays: payment captured, signed handler response. */
  function pay(orderId, { orderStatus = 'paid' } = {}) {
    const o = orders.get(orderId); const pid = `pay_${orderId.slice(6)}`; o.payment = pid; o.status = orderStatus;
    return { razorpay_order_id: orderId, razorpay_payment_id: pid, razorpay_signature: createHmac('sha256', SECRET).update(`${orderId}|${pid}`).digest('hex') };
  }
  return { env, call, signIn, pay, orders, clock };
}

test('admin adds slots; others cannot; visitors see free slots only when open', async () => {
  const { call, signIn, env } = await setup();
  const owner = await signIn('owner@example.com');
  const visitor = await signIn('eng@example.com');
  const starts = expandPattern({ from: '2026-12-14', to: '2026-12-15', weekdays: [1, 2], times: ['10:00', '10:30', '15:00'] });
  assert.equal((await call('/api/consult/admin/slots', { method: 'POST', cookie: visitor, body: { startsAt: starts } })).status, 403);
  assert.equal((await call('/api/consult/admin/slots', { method: 'POST', cookie: owner, body: { startsAt: starts }, origin: 'https://evil.example' })).status, 403);
  const r = await (await call('/api/consult/admin/slots', { method: 'POST', cookie: owner, body: { startsAt: starts } })).json();
  assert.equal(r.added, 4); // 10:30 overlaps 10:00 on both days
  assert.equal(r.skipped.length, 2);
  assert.equal((await call('/api/consult/admin/slots', { method: 'POST', cookie: owner, body: { startsAt: ['2026-12-01T04:30:00.000Z'] } })).status, 400);
  const pub = await (await call('/api/consult/slots')).json();
  assert.equal(pub.open, true);
  assert.equal(pub.slots.length, 4);
  assert.deepEqual(pub.price, { inr: 500, listInr: 2000, minutes: 60, maxHours: 3 });
  env.CONSULT_OPEN = '0';
  const closed = await (await call('/api/consult/slots')).json();
  assert.equal(closed.open, false);
  assert.deepEqual(closed.slots, []);
  assert.equal((await call('/api/consult/admin', { cookie: owner })).status, 200, 'admin works before bookings open');
});

async function withSlots(ctx, times = ['10:00', '15:00']) {
  const owner = await ctx.signIn('owner@example.com');
  await ctx.call('/api/consult/admin/slots', { method: 'POST', cookie: owner, body: { startsAt: expandPattern({ from: '2026-12-14', to: '2026-12-14', weekdays: [1], times }) } });
  const slots = (await (await ctx.call('/api/consult/slots')).json()).slots;
  return { owner, slots };
}
const COMPANY = { contactName: 'R. Kulkarni', designation: 'QA Manager', companyName: 'Shree Precision Tools Pvt. Ltd.', city: 'Pune', gstin: '27AAPFU0939F1ZV' };
const form = (slotId, extra = {}) => ({ slotId, topic: 'ISO 9001 certification', details: 'Preparing for stage 1 audit; need help with risk register.', company: COMPANY, ...extra });

test('book, pay, confirm: the slot is held, then booked, with a receipt; verify is idempotent', async () => {
  const ctx = await setup();
  const { slots, owner } = await withSlots(ctx);
  const a = await ctx.signIn('a@example.com');
  const b = await ctx.signIn('b@example.com');
  assert.equal((await ctx.call('/api/consult/book', { method: 'POST', body: form(slots[0].id) })).status, 401);
  assert.equal((await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: { ...form(slots[0].id), details: 'x' } })).status, 400);
  const bk = await (await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: form(slots[0].id) })).json();
  assert.match(bk.orderId, /^order_T/);
  assert.equal(bk.amount, 50000);
  assert.equal(bk.currency, 'INR');
  assert.equal(ctx.orders.get(bk.orderId).notes.kind, 'consult');
  // Held: gone from the public list, and nobody else can take it.
  assert.equal((await (await ctx.call('/api/consult/slots')).json()).slots.length, 1);
  assert.equal((await ctx.call('/api/consult/book', { method: 'POST', cookie: b, body: form(slots[0].id) })).status, 409);

  const paid = ctx.pay(bk.orderId);
  assert.equal((await ctx.call('/api/consult/verify', { method: 'POST', cookie: a, body: { ...paid, razorpay_signature: 'bad' } })).status, 400);
  assert.equal((await ctx.call('/api/consult/verify', { method: 'POST', cookie: b, body: paid })).status, 403, 'another account cannot claim the payment');
  const v = await (await ctx.call('/api/consult/verify', { method: 'POST', cookie: a, body: paid })).json();
  assert.equal(v.booking.status, 'paid');
  const again = await (await ctx.call('/api/consult/verify', { method: 'POST', cookie: a, body: paid })).json();
  assert.equal(again.booking.id, v.booking.id);
  const receipts = ctx.env.DB.rows('SELECT * FROM receipts');
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].plan, 'consult-60');
  assert.equal(receipts[0].amount_minor, 50000);

  const mine = await (await ctx.call('/api/consult/mine', { cookie: a })).json();
  assert.equal(mine.bookings.length, 1);
  assert.equal(mine.bookings[0].meetLink, null);
  assert.equal((await (await ctx.call('/api/consult/mine', { cookie: b })).json()).bookings.length, 0, 'b sees only their own');

  // Admin sees the booker and saves a meeting link; only allowed hosts.
  const adm = await (await ctx.call('/api/consult/admin', { cookie: owner })).json();
  assert.equal(adm.bookings[0].email, 'a@example.com');
  assert.equal(adm.slots.find((s) => s.id === slots[0].id).state, 'paid');
  assert.equal((await ctx.call('/api/consult/admin/booking', { method: 'POST', cookie: owner, body: { id: v.booking.id, action: 'meet', meetLink: 'https://evil.example/x' } })).status, 400);
  assert.equal((await ctx.call('/api/consult/admin/booking', { method: 'POST', cookie: owner, body: { id: v.booking.id, action: 'meet', meetLink: 'https://meet.google.com/abc-defg-hij' } })).status, 200);
  assert.equal((await (await ctx.call('/api/consult/mine', { cookie: a })).json()).bookings[0].meetLink, 'https://meet.google.com/abc-defg-hij');
  assert.equal((await ctx.call('/api/consult/admin/slot-delete', { method: 'POST', cookie: owner, body: { id: slots[0].id } })).status, 409, 'a booked slot cannot be removed');
});

test('a captured payment counts even before the order shows paid; webhook confirms too', async () => {
  const ctx = await setup();
  const { slots } = await withSlots(ctx);
  const a = await ctx.signIn('a@example.com');
  const bk = await (await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: form(slots[0].id) })).json();
  const p = ctx.pay(bk.orderId, { orderStatus: 'attempted' });
  const raw = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: p.razorpay_payment_id, order_id: bk.orderId } } } });
  assert.equal((await ctx.call('/api/consult/webhook', { method: 'POST', body: raw, origin: '', headers: { 'x-razorpay-signature': 'nope' } })).status, 400);
  const sig = createHmac('sha256', WH).update(raw).digest('hex');
  const w = await (await ctx.call('/api/consult/webhook', { method: 'POST', body: raw, origin: '', headers: { 'x-razorpay-signature': sig } })).json();
  assert.equal(w.ok, true);
  assert.equal(ctx.env.DB.rows('SELECT status FROM bookings')[0].status, 'paid');
  // The checkout handler arriving afterwards changes nothing.
  assert.equal((await (await ctx.call('/api/consult/verify', { method: 'POST', cookie: a, body: p })).json()).booking.status, 'paid');
  assert.equal(ctx.env.DB.rows('SELECT * FROM receipts').length, 1);
});

test('an expired hold frees the slot; a late payment for it becomes a refund, not a double booking', async () => {
  const ctx = await setup();
  const { slots, owner } = await withSlots(ctx);
  const a = await ctx.signIn('a@example.com');
  const b = await ctx.signIn('b@example.com');
  const first = await (await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: form(slots[0].id) })).json();
  ctx.clock.now = new Date(ctx.clock.now.getTime() + 16 * 60000);
  assert.equal((await (await ctx.call('/api/consult/slots')).json()).slots.length, 2, 'free again after 15 minutes');
  const second = await (await ctx.call('/api/consult/book', { method: 'POST', cookie: b, body: form(slots[0].id) })).json();
  assert.ok(second.orderId);
  assert.equal((await (await ctx.call('/api/consult/verify', { method: 'POST', cookie: b, body: ctx.pay(second.orderId) })).json()).booking.status, 'paid');
  const late = await (await ctx.call('/api/consult/verify', { method: 'POST', cookie: a, body: ctx.pay(first.orderId) })).json();
  assert.equal(late.booking.status, 'refund_due');
  assert.match(late.booking.note, /refund/);
  const adm = await (await ctx.call('/api/consult/admin', { cookie: owner })).json();
  assert.equal(adm.bookings.filter((x) => x.status === 'refund_due').length, 1);
  const id = late.booking.id;
  assert.equal((await ctx.call('/api/consult/admin/booking', { method: 'POST', cookie: owner, body: { id, action: 'refunded' } })).status, 200);
  assert.equal(ctx.env.DB.rows('SELECT status FROM receipts WHERE order_id = ?', first.orderId)[0].status, 'refunded');
});

test('cancelling: full refund 24 h ahead, none later; a new booking releases an unpaid hold', async () => {
  const ctx = await setup();
  const { slots, owner } = await withSlots(ctx);
  const a = await ctx.signIn('a@example.com');
  const h1 = await (await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: form(slots[0].id) })).json();
  const h2 = await (await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: form(slots[1].id) })).json();
  assert.equal(ctx.env.DB.rows('SELECT status FROM bookings WHERE id = ?', h1.bookingId)[0].status, 'cancelled');
  assert.equal((await (await ctx.call('/api/consult/slots')).json()).slots.length, 1);
  await ctx.call('/api/consult/verify', { method: 'POST', cookie: a, body: ctx.pay(h2.orderId) });
  // Monday 14 Dec 15:00 IST = 09:30 UTC. Now is 10 Dec: more than 24 h ahead.
  const c = await (await ctx.call('/api/consult/cancel', { method: 'POST', cookie: a, body: { bookingId: h2.bookingId } })).json();
  assert.equal(c.outcome, 'full_refund');
  assert.equal(c.booking.status, 'refund_due');
  assert.equal((await (await ctx.call('/api/consult/slots')).json()).slots.length, 2, 'slot reopened');

  const h3 = await (await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: form(slots[1].id) })).json();
  await ctx.call('/api/consult/verify', { method: 'POST', cookie: a, body: ctx.pay(h3.orderId) });
  ctx.clock.now = new Date('2026-12-14T00:00:00.000Z');
  const late = await (await ctx.call('/api/consult/cancel', { method: 'POST', cookie: a, body: { bookingId: h3.bookingId } })).json();
  assert.equal(late.outcome, 'no_refund');
  assert.equal(late.booking.status, 'cancelled');
  assert.equal((await ctx.call('/api/consult/cancel', { method: 'POST', cookie: owner, body: { bookingId: h3.bookingId } })).status, 404, 'only the booker can cancel');
});

test('consultant cancels: refund due and the slot is removed', async () => {
  const ctx = await setup();
  const { slots, owner } = await withSlots(ctx);
  const a = await ctx.signIn('a@example.com');
  const h = await (await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: form(slots[0].id) })).json();
  await ctx.call('/api/consult/verify', { method: 'POST', cookie: a, body: ctx.pay(h.orderId) });
  assert.equal((await ctx.call('/api/consult/admin/booking', { method: 'POST', cookie: owner, body: { id: h.bookingId, action: 'cancel' } })).status, 200);
  const row = ctx.env.DB.rows('SELECT status, cancelled_by FROM bookings WHERE id = ?', h.bookingId)[0];
  assert.deepEqual(row, { status: 'refund_due', cancelled_by: 'consultant' });
  assert.equal(ctx.env.DB.rows('SELECT blocked FROM consult_slots WHERE id = ?', slots[0].id)[0].blocked, 1, 'removed from offer');
});

test('closed, or without consent to the current notice, nobody can book', async () => {
  const ctx = await setup({ extra: { CONSULT_OPEN: '0' } });
  const { slots } = await withSlots(ctx);
  assert.deepEqual(slots, []);
  const a = await ctx.signIn('a@example.com');
  const sid = ctx.env.DB.rows('SELECT id FROM consult_slots')[0].id;
  assert.equal((await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: form(sid) })).status, 503);
  const ctx2 = await setup();
  const s2 = (await withSlots(ctx2)).slots;
  const b = await ctx2.signIn('b@example.com');
  ctx2.env.DB.rows("UPDATE users SET consent_version = 'old' WHERE email = 'b@example.com' RETURNING id");
  assert.equal((await ctx2.call('/api/consult/book', { method: 'POST', cookie: b, body: form(s2[0].id) })).status, 403);
});

test('account deletion cancels upcoming bookings with a refund due and erases the question', async () => {
  const ctx = await setup();
  const { slots } = await withSlots(ctx);
  const a = await ctx.signIn('a@example.com');
  const h = await (await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: form(slots[0].id) })).json();
  await ctx.call('/api/consult/verify', { method: 'POST', cookie: a, body: ctx.pay(h.orderId) });
  const exp = await (await ctx.call('/api/account/export', { cookie: a })).json();
  assert.equal(exp.consultations.length, 1);
  assert.equal((await ctx.call('/api/account/delete', { method: 'POST', cookie: a, body: { confirm: 'DELETE' } })).status, 200);
  const row = ctx.env.DB.rows('SELECT * FROM bookings')[0];
  assert.equal(row.status, 'refund_due');
  assert.equal(row.user_id, null);
  assert.equal(row.details, null);
  assert.equal(row.topic, null);
  assert.equal((await (await ctx.call('/api/consult/slots')).json()).slots.length, 2, 'slot reopened');
});

test('daily clean-up expires holds and erases questions 90 days after the meeting', async () => {
  const ctx = await setup();
  const { slots } = await withSlots(ctx);
  const a = await ctx.signIn('a@example.com');
  const h = await (await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: form(slots[0].id) })).json();
  const h2 = await (await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: form(slots[1].id) })).json();
  await ctx.call('/api/consult/verify', { method: 'POST', cookie: a, body: ctx.pay(h2.orderId) });
  void h;
  await dailyCleanup(ctx.env, new Date('2026-12-10T05:00:00.000Z'));
  assert.equal(ctx.env.DB.rows('SELECT status FROM bookings WHERE id = ?', h.bookingId)[0]?.status, 'cancelled');
  await dailyCleanup(ctx.env, new Date('2027-03-20T00:00:00.000Z'));
  const paid = ctx.env.DB.rows('SELECT * FROM bookings WHERE id = ?', h2.bookingId)[0];
  assert.equal(paid.details, null);
  assert.equal(paid.status, 'paid');
});

test('booking several back-to-back hours holds every slot and charges per hour', async () => {
  const ctx = await setup();
  const { slots } = await withSlots(ctx, ['10:00', '11:00', '12:00', '15:00']);
  const a = await ctx.signIn('a@example.com');
  const b = await ctx.signIn('b@example.com');
  assert.equal((await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: { ...form(slots[1].id), hours: 3 } })).status, 409, '12:00 then a gap');
  assert.equal((await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: { ...form(slots[0].id), hours: 4 } })).status, 400);
  const bk = await (await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: { ...form(slots[0].id), hours: 3 } })).json();
  assert.equal(bk.amount, 150000);
  assert.equal(ctx.orders.get(bk.orderId).notes.hours, 3);
  assert.deepEqual((await (await ctx.call('/api/consult/slots')).json()).slots.map((s) => s.id), [slots[3].id]);
  assert.equal((await ctx.call('/api/consult/book', { method: 'POST', cookie: b, body: form(slots[2].id) })).status, 409);
  const v = await (await ctx.call('/api/consult/verify', { method: 'POST', cookie: a, body: ctx.pay(bk.orderId) })).json();
  assert.equal(v.booking.status, 'paid');
  assert.equal(v.booking.minutes, 180);
  assert.equal(ctx.env.DB.rows('SELECT amount_minor FROM receipts')[0].amount_minor, 150000);
  const c = await (await ctx.call('/api/consult/cancel', { method: 'POST', cookie: a, body: { bookingId: bk.bookingId } })).json();
  assert.equal(c.outcome, 'full_refund');
  assert.equal((await (await ctx.call('/api/consult/slots')).json()).slots.length, 4, 'all three hours free again');
});

test('company details: GSTIN checksum, CIN/LLPIN, Udyam, and keys that spot the same company', () => {
  assert.equal(gstinValid('27AAPFU0939F1ZV'), true);
  assert.equal(gstinValid('29AAGCB7383J1Z4'), true);
  assert.equal(gstinValid('27AAPFU0939F1ZX'), false, 'wrong check character');
  assert.equal(gstinValid('27AAPFU0939F1Z'), false);
  assert.equal(cinValid('U72900MH2015PTC123456'), true);
  assert.equal(cinValid('AAB-1234'), true);
  assert.equal(cinValid('U72900MH2015XYZ123456'), false);
  assert.equal(udyamValid('UDYAM-MH-26-0012345'), true);
  assert.equal(udyamValid('UDYAM-MH-26-12345'), false);
  assert.equal(normCompany('M/s. Shree Precision Tools Pvt. Ltd.'), normCompany('Shree Precision Tools Private Limited'));
  assert.equal(checkCompany({ ...COMPANY, gstin: '' }, { claimFree: true }).ok, false, 'free hour needs an id');
  assert.equal(checkCompany({ ...COMPANY, gstin: '', udyam: 'udyam-mh-26-0012345' }, { claimFree: true }).company.udyam, 'UDYAM-MH-26-0012345');
  assert.equal(checkCompany({ ...COMPANY, companyName: '' }).ok, false);
  assert.equal(checkCompany({ ...COMPANY, phone: 'call me' }).ok, false);
  // Two GSTINs of one company (different states) share the PAN, so they share a key.
  const k1 = freeKeys({ companyName: 'A', gstin: '27AAPFU0939F1ZV' }, 'u_1'), k2 = freeKeys({ companyName: 'B', gstin: '29AAPFU0939F1ZR' }, 'u_2');
  assert.ok(k1.includes('pan:AAPFU0939F') && k2.includes('pan:AAPFU0939F'));
  assert.equal(priceForHours(1, true), 0);
  assert.equal(priceForHours(3, true), 1000);
});

test('free first hour: once per company; a 1-hour free booking needs no payment; cancelling in time gives it back', async () => {
  const ctx = await setup();
  const { slots, owner } = await withSlots(ctx, ['10:00', '11:00', '15:00']);
  const a = await ctx.signIn('a@example.com');
  const b = await ctx.signIn('b@example.com');
  const c = await ctx.signIn('c@example.com');
  assert.equal((await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: form(slots[0].id, { claimFree: true, company: { ...COMPANY, gstin: '' } }) })).status, 400);
  const f = await (await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: form(slots[0].id, { claimFree: true }) })).json();
  assert.equal(f.free, true);
  assert.equal(f.booking.status, 'paid');
  assert.equal(f.booking.amount, 0);
  assert.equal(ctx.orders.size, 0, 'no Razorpay order for a free hour');
  // Same company from another account (other-state GSTIN, same PAN), and same company name with a Udyam number: refused.
  const same = await ctx.call('/api/consult/book', { method: 'POST', cookie: b, body: form(slots[2].id, { claimFree: true, company: { ...COMPANY, gstin: '29AAPFU0939F1ZR' } }) });
  assert.equal(same.status, 409);
  assert.equal((await same.json()).error, 'free_used');
  assert.equal((await ctx.call('/api/consult/book', { method: 'POST', cookie: b, body: form(slots[2].id, { claimFree: true, company: { ...COMPANY, gstin: '', udyam: 'UDYAM-MH-26-0012345', companyName: 'Shree Precision Tools Private Limited' } }) })).status, 409);
  // Same account, different company: refused too (one free hour per account).
  assert.equal((await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: form(slots[2].id, { claimFree: true, company: { ...COMPANY, companyName: 'Other Co', gstin: '', cin: 'AAB-1234' } }) })).status, 409);
  // Paid booking without the free hour still works for b.
  const paidB = await (await ctx.call('/api/consult/book', { method: 'POST', cookie: b, body: form(slots[2].id) })).json();
  assert.equal(paidB.amount, 50000);
  // a cancels the free hour in time: it can be used again.
  const cx = await (await ctx.call('/api/consult/cancel', { method: 'POST', cookie: a, body: { bookingId: f.bookingId } })).json();
  assert.equal(cx.outcome, 'free_kept');
  assert.equal(cx.booking.status, 'cancelled');
  assert.equal(ctx.env.DB.rows('SELECT * FROM free_claims').length, 0);
  // 2 hours with the free hour: pays for one.
  const two = await (await ctx.call('/api/consult/book', { method: 'POST', cookie: c, body: form(slots[0].id, { hours: 2, claimFree: true }) })).json();
  assert.equal(two.amount, 50000);
  assert.equal(ctx.orders.get(two.orderId).notes.free, 1);
  const v = await (await ctx.call('/api/consult/verify', { method: 'POST', cookie: c, body: ctx.pay(two.orderId) })).json();
  assert.equal(v.booking.status, 'paid');
  assert.equal(v.booking.freeHour, true);
  const adm = await (await ctx.call('/api/consult/admin', { cookie: owner })).json();
  const row = adm.bookings.find((x) => x.id === two.bookingId);
  assert.equal(row.company.gstin, '27AAPFU0939F1ZV');
  assert.equal(row.company.contactName, 'R. Kulkarni');
  // Only hashes are stored for the free-hour check.
  assert.ok(ctx.env.DB.rows('SELECT key_hash FROM free_claims').every((x) => !x.key_hash.includes('AAPFU')));
});

test('a late cancellation uses up the free hour; contact details are erased after 90 days, company kept', async () => {
  const ctx = await setup();
  const { slots } = await withSlots(ctx);
  const a = await ctx.signIn('a@example.com');
  const f = await (await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: form(slots[0].id, { claimFree: true }) })).json();
  ctx.clock.now = new Date('2026-12-14T00:00:00.000Z');
  assert.equal((await (await ctx.call('/api/consult/cancel', { method: 'POST', cookie: a, body: { bookingId: f.bookingId } })).json()).outcome, 'free_used');
  assert.ok(ctx.env.DB.rows('SELECT * FROM free_claims').length > 0);
  await dailyCleanup(ctx.env, new Date('2027-04-01T00:00:00.000Z'));
  const row = ctx.env.DB.rows('SELECT * FROM bookings')[0];
  assert.equal(row.contact_name, null);
  assert.equal(row.details, null);
  assert.equal(row.company_name, 'Shree Precision Tools Pvt. Ltd.');
  assert.equal(row.gstin, '27AAPFU0939F1ZV');
});

test('before Razorpay is set up, only the free first hour can be booked', async () => {
  const ctx = await setup({ extra: { RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '', RAZORPAY_WEBHOOK_SECRET: '' } });
  const { slots } = await withSlots(ctx, ['10:00', '11:00']);
  const pub = await (await ctx.call('/api/consult/slots')).json();
  assert.equal(pub.open, true);
  assert.equal(pub.freeOnly, true);
  assert.equal(pub.slots.length, 2);
  const a = await ctx.signIn('a@example.com');
  const paid = await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: form(slots[0].id) });
  assert.equal(paid.status, 503);
  assert.equal((await paid.json()).error, 'paid_closed');
  assert.equal((await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: form(slots[0].id, { hours: 2, claimFree: true }) })).status, 503);
  const f = await (await ctx.call('/api/consult/book', { method: 'POST', cookie: a, body: form(slots[0].id, { claimFree: true }) })).json();
  assert.equal(f.booking.status, 'paid');
  assert.equal(f.booking.amount, 0);
  assert.equal(ctx.orders.size, 0);
  assert.equal((await ctx.call('/api/consult/verify', { method: 'POST', cookie: a, body: {} })).status, 503);
});

test('the Worker creates the tables itself; the embedded SQL matches the migration file', async () => {
  assert.equal(CONSULT_SCHEMA, readFileSync('migrations/0002_consultations.sql', 'utf8'));
  const db = makeD1();
  db.rows('DROP TABLE consult_slots'); db.rows('DROP TABLE bookings'); db.rows('DROP TABLE free_claims');
  await ensureSchema({ DB: db });
  assert.equal(db.rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('consult_slots', 'bookings', 'free_claims')").length, 3);
  // An old consult_slots table without the blocked column gets it.
  const old = makeD1();
  old.rows('DROP TABLE consult_slots');
  old.rows('CREATE TABLE consult_slots (id TEXT PRIMARY KEY, starts_at TEXT NOT NULL UNIQUE, minutes INTEGER NOT NULL, booking_id TEXT, created_at TEXT NOT NULL)');
  await ensureSchema({ DB: old });
  assert.ok(old.rows('PRAGMA table_info(consult_slots)').some((c) => c.name === 'blocked'));
});

test('standing availability: every day 07:00-23:00 IST for 30 days; removed slots stay removed', async () => {
  const ctx = await setup({ extra: { CONSULT_AUTOFILL: '1' } });
  const added = await ensureSlots(ctx.env, ctx.clock.now, { force: true });
  // 10 Dec 2026 10:00 IST now; lead time 3 h, so 10 Dec starts at 13:00 (11 slots), then 30 more days x 17.
  assert.equal(added, 11 + 30 * 17);
  const pub = await (await ctx.call('/api/consult/slots')).json();
  assert.equal(pub.slots[0].startsAt, istToUtc('2026-12-10', '13:00'));
  assert.equal(utcToIst(pub.slots.at(-1).startsAt).time, '23:00');
  assert.equal(await ensureSlots(ctx.env, ctx.clock.now, { force: true }), 0, 'nothing twice');
  const owner = await ctx.signIn('owner@example.com');
  const target = pub.slots[5];
  assert.equal((await ctx.call('/api/consult/admin/slot-delete', { method: 'POST', cookie: owner, body: { id: target.id } })).status, 200);
  await ensureSlots(ctx.env, ctx.clock.now, { force: true });
  const after = await (await ctx.call('/api/consult/slots')).json();
  assert.ok(!after.slots.some((s) => s.startsAt === target.startsAt), 'not re-added');
  // The admin can add it back.
  const r = await (await ctx.call('/api/consult/admin/slots', { method: 'POST', cookie: owner, body: { startsAt: [target.startsAt] } })).json();
  assert.equal(r.added, 1);
  assert.ok((await (await ctx.call('/api/consult/slots')).json()).slots.some((s) => s.startsAt === target.startsAt));
});

test('admin by email hash: the repo holds only a SHA-256 of the address', async () => {
  const ctx = await setup({ extra: { ADMIN_EMAILS: '', ADMIN_EMAIL_SHA256: await emailHash('Boss@Example.com') } });
  assert.equal(consultReady(ctx.env).ready, true);
  const boss = await ctx.signIn('boss@example.com');
  const other = await ctx.signIn('other@example.com');
  assert.equal((await ctx.call('/api/consult/admin', { cookie: boss })).status, 200);
  assert.equal((await ctx.call('/api/consult/admin', { cookie: other })).status, 403);
});
