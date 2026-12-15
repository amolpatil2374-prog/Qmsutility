// ISO consultation bookings: open slots, a 15-minute hold while the visitor pays with Razorpay,
// confirmation only after the server checks the payment signature, amount and currency, the
// visitor's own bookings and cancellation, and an admin view for Amol to set slots and manage bookings.
//
// Public:
//   GET  /api/consult/slots                       -> { open, price, slots: [{ id, startsAt, minutes }] }
// Signed in (writes need a same-origin Origin header):
//   POST /api/consult/book    { slotId, hours, topic, details, company, claimFree }
//        -> Razorpay order for the held slots, or a confirmed booking when the free first hour covers it
//   POST /api/consult/verify  { razorpay_order_id, razorpay_payment_id, razorpay_signature } -> { booking }
//   GET  /api/consult/mine                        -> { bookings }
//   POST /api/consult/cancel  { bookingId }       -> { booking, outcome }
// Razorpay:
//   POST /api/consult/webhook (payment.captured / order.paid; X-Razorpay-Signature)
// Admin (signed-in user whose Google email is in the ADMIN_EMAILS secret):
//   GET  /api/consult/admin                       -> { slots, bookings }
//   POST /api/consult/admin/slots        { startsAt: [iso…] }   add slots
//   POST /api/consult/admin/slot-delete  { id }                  remove a free slot
//   POST /api/consult/admin/booking      { id, action: 'meet'|'done'|'cancel'|'refunded', meetLink? }
//
// Bookings open when consultReady() finds CONSULT_OPEN, Google sign-in and ADMIN_EMAILS in place. Until the
// Razorpay keys are added too (payments: false), only the free first hour (1 hour) can be booked. The admin
// routes work before that, so slots can be set up first.
import { json, error, nowIso, newId, sameOrigin, readJson, sha256, POLICY_VERSION } from './http.js';
import { currentUser, accountsEnabled } from './auth.js';
import { razorpay, verifyCheckoutSignature, verifyWebhookSignature } from './payments.js';
import { CONSULT, checkRequest, checkCompany, freeKeys, bookable, cancelOutcome, cleanMeetLink, priceForHours, consecutive, expandPattern, utcToIst } from '../src/lib/consult.js';
import { CONSULT_SCHEMA } from './consult-schema.js';

const ENDED = ['expired', 'cancelled', 'refund_due', 'refunded'];
const ACTIVE = ['paid', 'done'];
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/;
const price = (hours, free = false) => ({ amount: priceForHours(hours, free) * 100, currency: CONSULT.currency });
const releaseFree = (env, bookingId) => env.DB.prepare('DELETE FROM free_claims WHERE booking_id = ?').bind(bookingId);
const hashKeys = (keys) => Promise.all(keys.map((k) => sha256(`consult-free:${k}`)));

/** What is still missing before visitors can book and pay. */
export function consultReady(env) {
  const missing = [], paymentsMissing = [];
  if (env.CONSULT_OPEN !== '1') missing.push('CONSULT_OPEN');
  if (!accountsEnabled(env)) missing.push('ACCOUNTS');
  if (!adminEmails(env).length) missing.push('ADMIN_EMAILS');
  for (const k of ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET']) if (!env[k]) paymentsMissing.push(k);
  const id = String(env.RAZORPAY_KEY_ID || '');
  const keyMode = id.startsWith('rzp_test_') ? 'test' : id.startsWith('rzp_live_') ? 'live' : null;
  if (env.RAZORPAY_KEY_ID && !keyMode) paymentsMissing.push('RAZORPAY_KEY_ID_FORMAT');
  const ready = missing.length === 0;
  const payments = ready && paymentsMissing.length === 0;
  return { ready, payments, missing: [...missing, ...paymentsMissing], mode: payments ? keyMode : null };
}

// Admins: ADMIN_EMAILS (secret, plain emails) and/or ADMIN_EMAIL_SHA256 (variable in wrangler.jsonc: SHA-256 of the
// lower-case email, base64url, so the public repo holds no email address). Comma-separated.
const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);
export const adminEmails = (env) => [...list(env.ADMIN_EMAILS).map((s) => s.toLowerCase()), ...list(env.ADMIN_EMAIL_SHA256)];
export const emailHash = (email) => sha256(String(email || '').trim().toLowerCase());
export async function isAdmin(env, user) {
  if (!user || !user.email) return false;
  const email = String(user.email).toLowerCase();
  if (list(env.ADMIN_EMAILS).map((s) => s.toLowerCase()).includes(email)) return true;
  const hashes = list(env.ADMIN_EMAIL_SHA256);
  return hashes.length > 0 && hashes.includes(await emailHash(email));
}

/** Creates the booking tables if they are missing (once per Worker instance). */
const schemaDone = new WeakSet();
export async function ensureSchema(env) {
  if (schemaDone.has(env.DB)) return;
  const statements = CONSULT_SCHEMA.replace(/--[^\n]*/g, '').split(';').map((s) => s.trim()).filter(Boolean);
  for (const sql of statements) await env.DB.prepare(sql).run();
  // Tables made before the `blocked` column existed.
  try { await env.DB.prepare('ALTER TABLE consult_slots ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0').run(); } catch { /* already there */ }
  schemaDone.add(env.DB);
}

/**
 * Keeps the standing weekly availability (CONSULT.availability) in place for the next daysAhead days.
 * Adds only missing start times that do not overlap an existing slot; removed (blocked) slots stay removed.
 * Runs at most once an hour per Worker instance, plus from the daily job.
 */
const lastFill = new WeakMap();
export async function ensureSlots(env, now = new Date(), { force = false } = {}) {
  const a = CONSULT.availability;
  if (!a || !a.times.length || env.CONSULT_AUTOFILL === '0' || !env.DB) return 0;
  if (!force && now.getTime() - (lastFill.get(env.DB) || 0) < 3600000) return 0;
  lastFill.set(env.DB, now.getTime());
  const from = utcToIst(now.toISOString()).date;
  const to = utcToIst(new Date(now.getTime() + a.daysAhead * 86400000).toISOString()).date;
  const minStart = now.getTime() + CONSULT.leadHours * 3600000;
  const wanted = expandPattern({ from, to, weekdays: a.weekdays, times: a.times }, 1000).filter((s) => Date.parse(s) >= minStart);
  if (!wanted.length) return 0;
  const existing = ((await env.DB.prepare('SELECT starts_at FROM consult_slots WHERE starts_at >= ? AND starts_at <= ?')
    .bind(nowIso(new Date(Date.parse(wanted[0]) - 86400000)), nowIso(new Date(Date.parse(wanted.at(-1)) + 86400000))).all()).results || []).map((r) => Date.parse(r.starts_at));
  const gap = CONSULT.minutes * 60000;
  const add = wanted.filter((s) => !existing.some((e) => Math.abs(e - Date.parse(s)) < gap));
  const t = nowIso(now);
  for (let i = 0; i < add.length; i += 50) {
    await env.DB.batch(add.slice(i, i + 50).map((s) => env.DB.prepare('INSERT OR IGNORE INTO consult_slots (id, starts_at, minutes, created_at) VALUES (?, ?, ?, ?)').bind(newId('s'), s, CONSULT.minutes, t)));
  }
  return add.length;
}

/** Is this Razorpay order a paid consultation at the catalogue price? */
export function checkConsultOrder(order, payment = null) {
  if (!order || order.notes?.kind !== 'consult' || !/^b_[\w-]+$/.test(order.notes?.booking || '')) return { ok: false, error: 'Not a consultation order' };
  const hours = Number(order.notes.hours);
  if (priceForHours(hours) === null) return { ok: false, error: 'Order is not for a number of hours we offer' };
  const p = price(hours, order.notes.free === 1 || order.notes.free === '1');
  if (order.currency !== p.currency || order.amount !== p.amount) return { ok: false, error: 'Order amount does not match the price' };
  const paidByPayment = !!payment && payment.status === 'captured' && payment.order_id === order.id
    && payment.amount === order.amount && payment.currency === order.currency;
  if (order.status !== 'paid' && !paidByPayment) return { ok: false, error: 'Order is not paid' };
  return { ok: true, bookingId: order.notes.booking, hours };
}

/** Points a slot at a booking if the slot is free, or held by a booking that has ended or run out. */
async function claimSlot(env, slotId, bookingId, t, minStart = '') {
  const r = await env.DB.prepare(`UPDATE consult_slots SET booking_id = ? WHERE id = ? AND starts_at >= ? AND (
      booking_id IS NULL OR booking_id = ? OR booking_id IN (
        SELECT id FROM bookings WHERE status IN ('expired', 'cancelled', 'refund_due', 'refunded') OR (status = 'held' AND hold_until < ?)))`)
    .bind(bookingId, slotId, minStart, bookingId, t).run();
  return r.meta && r.meta.changes === 1;
}
const releaseSlot = (env, bookingId) => env.DB.prepare('UPDATE consult_slots SET booking_id = NULL WHERE booking_id = ?').bind(bookingId);

const receiptNo = (t, orderId) => `QC-${t.slice(0, 10).replace(/-/g, '')}-${String(orderId).slice(-8).toUpperCase()}`;

/**
 * Marks the booking of a paid order as paid (idempotent on order id) and records a receipt.
 * If the hold ran out and someone else took the slot meanwhile, the booking becomes refund_due.
 */
export async function confirmPaid(env, order, paymentId, now = new Date(), payment = null) {
  const chk = checkConsultOrder(order, payment);
  if (!chk.ok) return { ok: false, error: chk.error };
  const t = nowIso(now);
  const b = await env.DB.prepare('SELECT * FROM bookings WHERE id = ? AND order_id = ?').bind(chk.bookingId, order.id).first();
  if (!b) return { ok: false, error: 'Booking not found' };
  if (b.amount_minor !== order.amount || b.minutes !== chk.hours * CONSULT.minutes) return { ok: false, error: 'Order does not match the booking' };
  if (['paid', 'done', 'refund_due', 'refunded'].includes(b.status)) return { ok: true, booking: b };
  let got = true;
  for (const id of b.slot_ids.split(',')) got = got && await claimSlot(env, id, b.id, t);
  const status = got ? 'paid' : 'refund_due';
  const note = got ? null : 'The time was taken by someone else after the 15-minute hold ran out; full refund due.';
  await env.DB.batch([
    ...(got ? [] : [releaseSlot(env, b.id), releaseFree(env, b.id)]),
    env.DB.prepare(`UPDATE bookings SET status = ?, payment_id = ?, paid_at = ?, hold_until = NULL, note = COALESCE(?, note)
      WHERE id = ? AND status NOT IN ('paid', 'done', 'refund_due', 'refunded')`).bind(status, paymentId || null, t, note, b.id),
    env.DB.prepare(`INSERT OR IGNORE INTO receipts (id, receipt_no, user_id, order_id, payment_id, plan, currency, amount_minor, status, issued_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(`r_${order.id}`, receiptNo(t, order.id), b.user_id, order.id, paymentId || null, CONSULT.id, order.currency, order.amount, 'paid', t),
  ]);
  return { ok: true, booking: await env.DB.prepare('SELECT * FROM bookings WHERE id = ?').bind(b.id).first() };
}

/** What a visitor sees about their own booking. */
function publicBooking(b) {
  return {
    id: b.id, startsAt: b.starts_at, minutes: b.minutes, status: b.status, topic: b.topic, details: b.details,
    meetLink: ACTIVE.includes(b.status) ? b.meet_link || null : null, orderId: b.order_id, paymentId: b.payment_id,
    company: b.company_name || null, freeHour: !!b.free_hour,
    amount: b.amount_minor / 100, currency: b.currency, holdUntil: b.status === 'held' ? b.hold_until : null, note: b.note || null, created: b.created_at,
  };
}

async function paidOrder(env, orderId, paymentId, fetchImpl) {
  const order = await razorpay(env, `/orders/${encodeURIComponent(orderId)}`, {}, fetchImpl);
  let payment = null;
  if (order.status !== 'paid' && /^pay_\w+$/.test(paymentId || '')) payment = await razorpay(env, `/payments/${encodeURIComponent(paymentId)}`, {}, fetchImpl);
  return { order, payment };
}

export async function handleConsult(request, env, { fetchImpl = fetch, now = () => new Date() } = {}) {
  const url = new URL(request.url);
  const path = url.pathname, method = request.method;
  if (!env.DB) return error(503, 'consult_off', 'Bookings are not open yet.');
  const state = consultReady(env);
  const t = nowIso(now());
  await ensureSchema(env);
  if (path === '/api/consult/slots' || path === '/api/consult/admin') await ensureSlots(env, now());

  try {
    if (path === '/api/consult/slots' && method === 'GET') {
      const horizon = nowIso(new Date(now().getTime() + CONSULT.horizonDays * 86400000));
      const lead = nowIso(new Date(now().getTime() + CONSULT.leadHours * 3600000));
      const rows = state.ready ? (await env.DB.prepare(`SELECT s.id, s.starts_at, s.minutes FROM consult_slots s
          LEFT JOIN bookings b ON b.id = s.booking_id
          WHERE s.blocked = 0 AND s.starts_at >= ? AND s.starts_at <= ? AND (s.booking_id IS NULL OR b.id IS NULL
            OR b.status IN ('expired', 'cancelled', 'refund_due', 'refunded') OR (b.status = 'held' AND b.hold_until < ?))
          ORDER BY s.starts_at LIMIT 300`).bind(lead, horizon, t).all()).results || [] : [];
      return json({ open: state.ready, payments: state.payments, freeOnly: state.ready && !state.payments, mode: state.mode, price: { inr: CONSULT.inr, listInr: CONSULT.listInr, minutes: CONSULT.minutes, maxHours: CONSULT.maxHours },
        slots: rows.map((r) => ({ id: r.id, startsAt: r.starts_at, minutes: r.minutes })) });
    }

    if (path === '/api/consult/webhook' && method === 'POST') {
      if (!state.payments) return json({ ignored: true, reason: 'closed' });
      const raw = await request.text();
      if (!(await verifyWebhookSignature(raw, request.headers.get('x-razorpay-signature'), env.RAZORPAY_WEBHOOK_SECRET))) return json({ error: 'Bad signature' }, 400);
      const evt = JSON.parse(raw);
      const orderId = evt?.payload?.payment?.entity?.order_id || evt?.payload?.order?.entity?.id;
      if (!['payment.captured', 'order.paid'].includes(evt.event) || !orderId) return json({ ignored: true });
      const paymentId = evt?.payload?.payment?.entity?.id;
      const { order, payment } = await paidOrder(env, orderId, paymentId, fetchImpl);
      const r = await confirmPaid(env, order, paymentId, now(), payment);
      return json(r.ok ? { ok: true } : { ignored: true, reason: r.error });
    }

    if (method !== 'GET' && !sameOrigin(request)) return error(403, 'bad_origin', 'Request blocked.');
    const user = await currentUser(request, env, now());
    if (!user) return error(401, 'signed_out', 'Please sign in with Google to book.');

    if (path.startsWith('/api/consult/admin')) {
      if (!(await isAdmin(env, user))) return error(403, 'not_admin', 'This page is for the site owner.');
      return await admin(request, env, path, method, now());
    }

    if (path === '/api/consult/mine' && method === 'GET') {
      const r = await env.DB.prepare(`SELECT * FROM bookings WHERE user_id = ? AND status != 'expired'
        AND NOT (status IN ('held', 'cancelled') AND paid_at IS NULL AND (hold_until IS NULL OR hold_until < ?)) ORDER BY starts_at DESC LIMIT 50`).bind(user.id, t).all();
      return json({ bookings: (r.results || []).map(publicBooking) });
    }

    if (path === '/api/consult/book' && method === 'POST') {
      if (!state.ready) return error(503, 'closed', 'Bookings are not open yet.');
      if (user.consent_version !== POLICY_VERSION) return error(403, 'consent_required', 'Please accept the current privacy notice on your account page first.');
      const b = await readJson(request, 8000);
      const req = checkRequest(b);
      if (!req.ok) return error(400, 'form', req.error);
      const claimFree = CONSULT.freeFirstHour && b.claimFree === true;
      if (!state.payments && !(claimFree && Number(b.hours || 1) === 1)) return error(503, 'paid_closed', "Paid hours open soon. For now you can book your company's free first hour (1 hour).");
      const co = checkCompany(b.company, { claimFree });
      if (!co.ok) return error(400, 'company', co.error);
      const keyHashes = claimFree ? await hashKeys(freeKeys(co.company, user.id)) : [];
      const hours = Number(b.hours || 1);
      if (priceForHours(hours) === null) return error(400, 'hours', `Book between 1 and ${CONSULT.maxHours} hours.`);
      const slot = await env.DB.prepare('SELECT * FROM consult_slots WHERE id = ? AND blocked = 0').bind(String(b.slotId || '')).first();
      if (!slot || !bookable(slot.starts_at, now())) return error(409, 'slot', 'That time is no longer available. Please choose another.');
      const later = (await env.DB.prepare('SELECT id, starts_at AS startsAt FROM consult_slots WHERE blocked = 0 AND starts_at >= ? AND starts_at < ? ORDER BY starts_at')
        .bind(slot.starts_at, nowIso(new Date(Date.parse(slot.starts_at) + hours * CONSULT.minutes * 60000))).all()).results || [];
      const run = consecutive(later, slot.id, hours);
      if (!run) return error(409, 'slot', `${hours} back-to-back hours are not free from that time. Choose fewer hours or another time.`);
      const upcoming = await env.DB.prepare("SELECT COUNT(*) AS n FROM bookings WHERE user_id = ? AND status = 'paid' AND starts_at > ?").bind(user.id, t).first();
      if (upcoming.n >= CONSULT.maxUpcoming) return error(409, 'limit', `You already have ${CONSULT.maxUpcoming} upcoming consultations. Please book more after one of them.`);
      // Starting a new booking gives up any slot this account is still holding.
      const holds = (await env.DB.prepare("SELECT id FROM bookings WHERE user_id = ? AND status = 'held'").bind(user.id).all()).results || [];
      for (const h of holds) await env.DB.batch([env.DB.prepare("UPDATE bookings SET status = 'cancelled', cancelled_at = ?, cancelled_by = 'user' WHERE id = ? AND status = 'held'").bind(t, h.id), releaseSlot(env, h.id), releaseFree(env, h.id)]);
      if (claimFree) {
        const used = await env.DB.prepare(`SELECT 1 AS x FROM free_claims WHERE key_hash IN (${keyHashes.map(() => '?').join(',')}) LIMIT 1`).bind(...keyHashes).first();
        if (used) return error(409, 'free_used', 'The free first hour has already been used by this company or account. You can still book paid hours.');
      }

      const id = newId('b');
      const holdUntil = nowIso(new Date(now().getTime() + CONSULT.holdMinutes * 60000));
      const minStart = nowIso(new Date(now().getTime() + CONSULT.leadHours * 3600000));
      const c = co.company;
      const amount = price(hours, claimFree).amount;
      await env.DB.prepare(`INSERT INTO bookings (id, slot_ids, user_id, starts_at, minutes, status, topic, details, contact_name, designation, phone, company_name, city, gstin, cin, udyam, free_hour,
          currency, amount_minor, hold_until, created_at) VALUES (?, ?, ?, ?, ?, 'held', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, run.map((s) => s.id).join(','), user.id, slot.starts_at, hours * CONSULT.minutes, req.topic, req.details, c.contactName, c.designation || null, c.phone || null, c.companyName, c.city || null,
          c.gstin || null, c.cin || null, c.udyam || null, claimFree ? 1 : 0, CONSULT.currency, amount, holdUntil, t).run();
      let got = true;
      for (const s of run) got = got && await claimSlot(env, s.id, id, t, minStart);
      if (!got) {
        await env.DB.batch([env.DB.prepare('DELETE FROM bookings WHERE id = ?').bind(id), releaseSlot(env, id)]);
        return error(409, 'slot', 'Someone has just booked that time. Please choose another.');
      }
      if (claimFree) {
        try { await env.DB.batch(keyHashes.map((k) => env.DB.prepare('INSERT INTO free_claims (key_hash, booking_id, created_at) VALUES (?, ?, ?)').bind(k, id, t))); }
        catch {
          await env.DB.batch([env.DB.prepare('DELETE FROM bookings WHERE id = ?').bind(id), releaseSlot(env, id)]);
          return error(409, 'free_used', 'The free first hour has already been used by this company or account. You can still book paid hours.');
        }
      }
      if (amount === 0) { // the free hour covers the whole booking: confirmed now, no payment
        await env.DB.prepare("UPDATE bookings SET status = 'paid', paid_at = ?, hold_until = NULL WHERE id = ?").bind(t, id).run();
        return json({ bookingId: id, hours, free: true, booking: publicBooking(await env.DB.prepare('SELECT * FROM bookings WHERE id = ?').bind(id).first()) });
      }
      let order;
      try {
        order = await razorpay(env, '/orders', { method: 'POST', body: JSON.stringify({ amount, currency: CONSULT.currency, receipt: id.slice(0, 40), notes: { kind: 'consult', booking: id, user: user.id, product: CONSULT.id, hours, free: claimFree ? 1 : 0 } }) }, fetchImpl);
      } catch {
        await env.DB.batch([env.DB.prepare('DELETE FROM bookings WHERE id = ?').bind(id), releaseSlot(env, id), releaseFree(env, id)]);
        return error(502, 'payment', 'Checkout could not start. Please try again in a minute.');
      }
      await env.DB.prepare('UPDATE bookings SET order_id = ? WHERE id = ?').bind(order.id, id).run();
      return json({ bookingId: id, hours, orderId: order.id, amount: order.amount, currency: order.currency, keyId: env.RAZORPAY_KEY_ID, holdUntil, startsAt: slot.starts_at, mode: state.mode,
        prefill: { name: user.name || '', email: user.email || '' } });
    }

    if (path === '/api/consult/verify' && method === 'POST') {
      if (!state.payments) return error(503, 'closed', 'Payments are not open yet.');
      const b = await readJson(request, 2000);
      if (!(await verifyCheckoutSignature(b.razorpay_order_id, b.razorpay_payment_id, b.razorpay_signature, env.RAZORPAY_KEY_SECRET))) return error(400, 'signature', 'Payment signature does not match.');
      const { order, payment } = await paidOrder(env, b.razorpay_order_id, b.razorpay_payment_id, fetchImpl);
      if (order.notes?.user !== user.id) return error(403, 'not_yours', 'This payment belongs to another account.');
      const r = await confirmPaid(env, order, b.razorpay_payment_id, now(), payment);
      if (!r.ok) return error(402, 'unpaid', r.error);
      return json({ booking: publicBooking(r.booking) });
    }

    if (path === '/api/consult/cancel' && method === 'POST') {
      const b = await readJson(request, 1000);
      const bk = await env.DB.prepare('SELECT * FROM bookings WHERE id = ? AND user_id = ?').bind(String(b.bookingId || ''), user.id).first();
      if (!bk) return error(404, 'not_found', 'Booking not found.');
      let status, outcome;
      if (bk.status === 'held') { status = 'cancelled'; outcome = 'not_charged'; }
      else if (bk.status === 'paid') {
        outcome = cancelOutcome(bk.starts_at, now());
        if (outcome === 'too_late') return error(400, 'too_late', 'This consultation has already started.');
        status = outcome === 'full_refund' && bk.amount_minor > 0 ? 'refund_due' : 'cancelled';
        if (bk.amount_minor === 0) outcome = outcome === 'full_refund' ? 'free_kept' : 'free_used';
      } else return error(400, 'state', 'This booking cannot be cancelled.');
      // Cancelling in time gives the free hour back; a late cancellation uses it up.
      const giveBack = outcome === 'not_charged' || outcome === 'full_refund' || outcome === 'free_kept';
      await env.DB.batch([
        env.DB.prepare("UPDATE bookings SET status = ?, cancelled_at = ?, cancelled_by = 'user', hold_until = NULL WHERE id = ? AND status = ?").bind(status, t, bk.id, bk.status),
        releaseSlot(env, bk.id),
        ...(giveBack ? [releaseFree(env, bk.id)] : []),
      ]);
      return json({ outcome, booking: publicBooking(await env.DB.prepare('SELECT * FROM bookings WHERE id = ?').bind(bk.id).first()) });
    }
    return error(404, 'not_found', 'Not found.');
  } catch (e) {
    if (e.status) return error(e.status, 'request', 'Bad request.');
    return error(500, 'server', 'Something went wrong. Please try again, or write to connect@flow360.tech.');
  }
}

async function admin(request, env, path, method, now) {
  const t = nowIso(now);
  if (path === '/api/consult/admin' && method === 'GET') {
    const from = nowIso(new Date(now.getTime() - 30 * 86400000));
    const [slots, bookings] = await Promise.all([
      env.DB.prepare(`SELECT s.id, s.starts_at, s.minutes, s.booking_id, b.status FROM consult_slots s LEFT JOIN bookings b ON b.id = s.booking_id
        WHERE s.blocked = 0 AND s.starts_at >= ? ORDER BY s.starts_at LIMIT 800`).bind(nowIso(new Date(now.getTime() - 86400000))).all(),
      env.DB.prepare(`SELECT b.*, u.email, u.name FROM bookings b LEFT JOIN users u ON u.id = b.user_id
        WHERE (b.starts_at >= ? AND b.status IN ('paid', 'done', 'refund_due', 'refunded', 'cancelled', 'held')) OR b.status = 'refund_due'
        ORDER BY b.starts_at LIMIT 500`).bind(from).all(),
    ]);
    const live = (s) => s.booking_id && s.status && !ENDED.includes(s.status);
    return json({
      now: t,
      slots: (slots.results || []).map((s) => ({ id: s.id, startsAt: s.starts_at, minutes: s.minutes, state: live(s) ? s.status : 'open' })),
      bookings: (bookings.results || []).filter((b) => b.status !== 'held' || b.hold_until >= t).map((b) => ({
        id: b.id, startsAt: b.starts_at, minutes: b.minutes, status: b.status, topic: b.topic, details: b.details, email: b.email || null, name: b.name || null,
        company: { contactName: b.contact_name, designation: b.designation, phone: b.phone, companyName: b.company_name, city: b.city, gstin: b.gstin, cin: b.cin, udyam: b.udyam }, freeHour: !!b.free_hour,
        meetLink: b.meet_link, orderId: b.order_id, paymentId: b.payment_id, amount: b.amount_minor / 100, note: b.note, cancelledBy: b.cancelled_by,
      })),
    });
  }
  if (path === '/api/consult/admin/slots' && method === 'POST') {
    const b = await readJson(request, 50_000);
    const list = Array.isArray(b.startsAt) ? b.startsAt.map(String) : [];
    if (!list.length || list.length > 200) return error(400, 'slots', 'Send between 1 and 200 start times.');
    const max = now.getTime() + CONSULT.horizonDays * 86400000;
    const bad = list.find((s) => !ISO_RE.test(s) || Date.parse(s) <= now.getTime() || Date.parse(s) > max);
    if (bad) return error(400, 'slots', `Start times must be in the future and within ${CONSULT.horizonDays} days (${bad}).`);
    const rows = (await env.DB.prepare('SELECT starts_at, blocked FROM consult_slots WHERE starts_at >= ?').bind(nowIso(new Date(now.getTime() - 86400000))).all()).results || [];
    const blocked = new Set(rows.filter((r) => r.blocked).map((r) => r.starts_at));
    const existing = rows.filter((r) => !r.blocked).map((r) => Date.parse(r.starts_at));
    const gap = CONSULT.minutes * 60000;
    const added = [], restored = [], skipped = [];
    for (const s of [...new Set(list)].sort()) {
      const ms = Date.parse(s);
      if (existing.some((e) => Math.abs(e - ms) < gap)) { skipped.push(s); continue; }
      existing.push(ms);
      (blocked.has(s) ? restored : added).push(s);
    }
    const stmts = [
      ...added.map((s) => env.DB.prepare('INSERT INTO consult_slots (id, starts_at, minutes, created_at) VALUES (?, ?, ?, ?)').bind(newId('s'), s, CONSULT.minutes, t)),
      ...restored.map((s) => env.DB.prepare('UPDATE consult_slots SET blocked = 0, booking_id = NULL WHERE starts_at = ?').bind(s)),
    ];
    if (stmts.length) await env.DB.batch(stmts);
    return json({ added: added.length + restored.length, skipped });
  }
  if (path === '/api/consult/admin/slot-delete' && method === 'POST') {
    const b = await readJson(request, 1000);
    const s = await env.DB.prepare(`SELECT s.id, b.status, b.hold_until FROM consult_slots s LEFT JOIN bookings b ON b.id = s.booking_id WHERE s.id = ?`).bind(String(b.id || '')).first();
    if (!s) return error(404, 'not_found', 'Slot not found.');
    if (s.status && (ACTIVE.includes(s.status) || (s.status === 'held' && s.hold_until >= t))) return error(409, 'booked', 'This slot is booked. Cancel the booking first.');
    // Kept as blocked, so the weekly availability does not add it back.
    await env.DB.prepare('UPDATE consult_slots SET blocked = 1, booking_id = NULL WHERE id = ?').bind(s.id).run();
    return json({ ok: true });
  }
  if (path === '/api/consult/admin/booking' && method === 'POST') {
    const b = await readJson(request, 3000);
    const bk = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?').bind(String(b.id || '')).first();
    if (!bk) return error(404, 'not_found', 'Booking not found.');
    if (b.action === 'meet') {
      if (!ACTIVE.includes(bk.status)) return error(400, 'state', 'Only confirmed bookings get a meeting link.');
      const link = cleanMeetLink(b.meetLink);
      if (link === null) return error(400, 'link', 'Paste an https link from Google Meet, Zoom, Teams or Jitsi.');
      await env.DB.prepare('UPDATE bookings SET meet_link = ? WHERE id = ?').bind(link || null, bk.id).run();
    } else if (b.action === 'done') {
      if (bk.status !== 'paid') return error(400, 'state', 'Only confirmed bookings can be marked done.');
      await env.DB.prepare("UPDATE bookings SET status = 'done' WHERE id = ? AND status = 'paid'").bind(bk.id).run();
    } else if (b.action === 'cancel') {
      if (bk.status !== 'paid') return error(400, 'state', 'Only confirmed bookings can be cancelled here.');
      // The consultant cannot make it: the visitor gets a full refund (and the free hour back), and the slot is removed.
      await env.DB.batch([
        env.DB.prepare("UPDATE bookings SET status = ?, cancelled_at = ?, cancelled_by = 'consultant' WHERE id = ? AND status = 'paid'").bind(bk.amount_minor > 0 ? 'refund_due' : 'cancelled', t, bk.id),
        env.DB.prepare('UPDATE consult_slots SET blocked = 1, booking_id = NULL WHERE booking_id = ?').bind(bk.id),
        releaseFree(env, bk.id),
      ]);
    } else if (b.action === 'refunded') {
      if (bk.status !== 'refund_due') return error(400, 'state', 'Only bookings waiting for a refund can be marked refunded.');
      await env.DB.batch([
        env.DB.prepare("UPDATE bookings SET status = 'refunded' WHERE id = ? AND status = 'refund_due'").bind(bk.id),
        env.DB.prepare("UPDATE receipts SET status = 'refunded' WHERE order_id = ?").bind(bk.order_id),
      ]);
    } else return error(400, 'action', 'Unknown action.');
    return json({ ok: true });
  }
  return error(404, 'not_found', 'Not found.');
}

/** Account deletion: upcoming paid bookings are cancelled with a refund due; questions are erased. */
export async function forgetBookings(env, userId, now = new Date()) {
  await ensureSchema(env);
  const t = nowIso(now);
  const upcoming = (await env.DB.prepare("SELECT id FROM bookings WHERE user_id = ? AND ((status = 'paid' AND starts_at > ?) OR status = 'held')").bind(userId, t).all()).results || [];
  return [
    ...upcoming.map((b) => releaseSlot(env, b.id)),
    env.DB.prepare(`UPDATE bookings SET status = CASE WHEN status = 'paid' AND starts_at > ? THEN 'refund_due' WHEN status = 'held' THEN 'cancelled' ELSE status END,
      note = CASE WHEN status = 'paid' AND starts_at > ? THEN 'Account deleted before the consultation; full refund due.' ELSE note END,
      cancelled_at = CASE WHEN (status = 'paid' AND starts_at > ?) OR status = 'held' THEN ? ELSE cancelled_at END,
      topic = NULL, details = NULL, contact_name = NULL, designation = NULL, phone = NULL, meet_link = NULL, user_id = NULL WHERE user_id = ?`).bind(t, t, t, t, userId),
  ];
}

/** Daily job: expire unpaid holds, erase questions and contact details 90 days after the meeting, drop old holds and 3-year-old free-hour records. */
export async function consultCleanup(env, now = new Date()) {
  await ensureSchema(env);
  const t = nowIso(now);
  const old = nowIso(new Date(now.getTime() - CONSULT.keepDetailsDays * 86400000));
  const month = nowIso(new Date(now.getTime() - 30 * 86400000));
  await env.DB.batch([
    env.DB.prepare(`UPDATE consult_slots SET booking_id = NULL WHERE booking_id IN (SELECT id FROM bookings WHERE status = 'held' AND hold_until < ?)`).bind(t),
    env.DB.prepare(`DELETE FROM free_claims WHERE booking_id IN (SELECT id FROM bookings WHERE status = 'held' AND hold_until < ?)`).bind(t),
    env.DB.prepare("UPDATE bookings SET status = 'expired', hold_until = NULL WHERE status = 'held' AND hold_until < ?").bind(t),
    env.DB.prepare(`UPDATE bookings SET topic = NULL, details = NULL, contact_name = NULL, designation = NULL, phone = NULL
      WHERE starts_at < ? AND (topic IS NOT NULL OR details IS NOT NULL OR contact_name IS NOT NULL)`).bind(old),
    env.DB.prepare('DELETE FROM free_claims WHERE created_at < ?').bind(nowIso(new Date(now.getTime() - 3 * 365 * 86400000))),
    env.DB.prepare("DELETE FROM bookings WHERE status IN ('expired', 'cancelled') AND paid_at IS NULL AND created_at < ?").bind(month),
    env.DB.prepare('DELETE FROM consult_slots WHERE booking_id IS NULL AND starts_at < ?').bind(month),
    // (old blocked slots go too: they are in the past, so the availability no longer adds them)
  ]);
}
