// ISO consultation bookings: catalogue, consultant profile, time helpers, calendar files and the
// cancellation rule. Shared by the booking page, the admin page and the Worker (worker/consult.js),
// so the price the page shows is the price the server charges.
//
// Visitors book one or more back-to-back one-hour slots. We assign the most experienced consultant
// available; named profiles (CONSULTANTS) are shown only once Amol supplies real, checkable details.

/** Price per session in rupees, GST included. `listInr` is the standard rate shown struck through. */
export const CONSULT = Object.freeze({
  id: 'consult-60',
  name: 'ISO consultation (online)',
  minutes: 60,            // one slot; a booking is 1 to maxHours back-to-back slots
  maxHours: 3,
  inr: 500,               // per hour
  listInr: 2000,
  currency: 'INR',
  holdMinutes: 15,        // a slot is held this long while the visitor pays
  cancelHours: 24,        // cancel at least this long before the start for a full refund
  leadHours: 3,           // slots closer than this to now are not offered
  horizonDays: 90,        // admin can add slots up to this far ahead
  keepDetailsDays: 90,    // the visitor's question is deleted this long after the meeting
  maxUpcoming: 3,         // paid upcoming bookings per account
  freeFirstHour: true,
  // Standing availability (Amol, 2026-12-12): every day, slots starting 07:00 to 23:00 IST (last ends at
  // midnight). The Worker keeps slots for the next `daysAhead` days in place; the admin can remove any.
  availability: Object.freeze({ weekdays: [0, 1, 2, 3, 4, 5, 6], times: ['07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00', '22:00', '23:00'], daysAhead: 30 }),    // one free first hour per company (checked on PAN/CIN/LLPIN/Udyam, name and account)
});

/**
 * Named consultant profiles, optional. Filled in only with details Amol confirms, for example:
 * { name: '…', role: 'ISO consultant', qualifications: ['…'], experience: '…', languages: ['English', 'Hindi'] }
 * Never add a person, credential, review or rating that has not been confirmed.
 */
export const CONSULTANTS = [];

export const TOPICS = [
  'ISO 9001 certification',
  'IATF 16949',
  'ISO 14001 / ISO 45001',
  'ISO/IEC 17025 (labs, NABL)',
  'Internal audit or audit findings',
  'QA / QC activities and inspection',
  'Quality tools (SPC, MSA, FMEA, PPAP, 8D)',
  'Something else',
];

export const DETAILS_MIN = 10;
export const DETAILS_MAX = 1000;
export const IST_OFFSET_MIN = 330; // India Standard Time is UTC+5:30 all year (no daylight saving)

export const consultantsReady = (list = CONSULTANTS) => Array.isArray(list) && list.length > 0
  && list.every((c) => c && typeof c.name === 'string' && c.name.trim() && Array.isArray(c.qualifications) && c.qualifications.length > 0);

/** Price in rupees for a number of hours (less one hour if the free first hour applies), or null. */
export function priceForHours(hours, free = false, c = CONSULT) {
  const h = Number(hours);
  if (!(Number.isInteger(h) && h >= 1 && h <= c.maxHours)) return null;
  return (h - (free && c.freeFirstHour ? 1 : 0)) * c.inr;
}

// ---------- company details ----------
const B36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** GSTIN: 2-digit state code, PAN, entity number, 'Z', check character (base-36 weighted checksum). */
export function gstinValid(g) {
  const v = String(g || '').toUpperCase();
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v)) return false;
  const state = Number(v.slice(0, 2));
  if (state < 1 || state > 38 && state !== 97 && state !== 99) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) { const p = B36.indexOf(v[i]) * (i % 2 ? 2 : 1); sum += Math.floor(p / 36) + (p % 36); }
  return B36[(36 - (sum % 36)) % 36] === v[14];
}
export const panFromGstin = (g) => String(g || '').toUpperCase().slice(2, 12);
/** Company CIN (21 characters) or LLP identification number (AAA-1234). */
export const cinValid = (c) => /^[LU]\d{5}[A-Z]{2}\d{4}(PLC|PTC|GOI|SGC|FLC|FTC|GAP|GAT|NPL|ULL|ULT|OPC)\d{6}$/.test(String(c || '').toUpperCase())
  || /^[A-Z]{3}-\d{4}$/.test(String(c || '').toUpperCase());
export const udyamValid = (u) => /^UDYAM-[A-Z]{2}-\d{2}-\d{7}$/.test(String(u || '').toUpperCase());
const clip = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
/** Lower-case company name without legal suffixes and punctuation, for spotting the same company. */
export function normCompany(name) {
  return String(name || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\b(private|pvt|limited|ltd|llp|opc|india|co|company|the|and|m s|ms)\b/g, ' ').replace(/\s+/g, '');
}

/**
 * Company form check. Needs a company and contact name; GSTIN, CIN/LLPIN and Udyam are optional but
 * must be valid if given, and at least one is needed to claim the free first hour.
 */
export function checkCompany(f = {}, { claimFree = false } = {}) {
  const out = {
    contactName: clip(f.contactName, 80), designation: clip(f.designation, 80), phone: clip(f.phone, 20),
    companyName: clip(f.companyName, 120), city: clip(f.city, 60),
    gstin: clip(f.gstin, 15).toUpperCase().replace(/\s/g, ''), cin: clip(f.cin, 21).toUpperCase().replace(/\s/g, ''), udyam: clip(f.udyam, 19).toUpperCase().replace(/\s/g, ''),
  };
  if (out.contactName.length < 2) return { ok: false, error: 'Enter your name.' };
  if (normCompany(out.companyName).length < 2) return { ok: false, error: 'Enter your company name.' };
  if (out.phone && !/^\+?[\d -]{8,18}$/.test(out.phone)) return { ok: false, error: 'Enter a phone number with digits only, or leave it empty.' };
  if (out.gstin && !gstinValid(out.gstin)) return { ok: false, error: 'That GSTIN does not look right. Check it on your GST certificate.' };
  if (out.cin && !cinValid(out.cin)) return { ok: false, error: 'That CIN or LLPIN does not look right (CIN has 21 characters; LLPIN looks like AAA-1234).' };
  if (out.udyam && !udyamValid(out.udyam)) return { ok: false, error: 'That Udyam number does not look right (UDYAM-XX-00-0000000).' };
  if (claimFree && !out.gstin && !out.cin && !out.udyam) return { ok: false, error: 'For the free first hour, enter your GSTIN, CIN/LLPIN or Udyam number.' };
  return { ok: true, company: out };
}

/** Keys that mark a free hour as used: PAN (from GSTIN), CIN/LLPIN, Udyam, company name, account. */
export function freeKeys(company, userId) {
  const k = [`user:${userId}`, `name:${normCompany(company.companyName)}`];
  if (company.gstin) k.push(`pan:${panFromGstin(company.gstin)}`);
  if (company.cin) k.push(`cin:${company.cin}`);
  if (company.udyam) k.push(`udyam:${company.udyam}`);
  return k;
}

/**
 * The slots a booking of `hours` starting at `start` would use: the start slot and the next ones,
 * each starting exactly one slot length after the one before. `slots` is a list of { id, startsAt }.
 * Returns the list, or null when they are not all there.
 */
export function consecutive(slots, startId, hours, c = CONSULT) {
  const byTime = new Map(slots.map((s) => [Date.parse(s.startsAt), s]));
  const first = slots.find((s) => s.id === startId);
  if (!first || priceForHours(hours, c) === null) return null;
  const out = [];
  for (let i = 0; i < hours; i++) {
    const s = byTime.get(Date.parse(first.startsAt) + i * c.minutes * 60000);
    if (!s) return null;
    out.push(s);
  }
  return out;
}

/** Booking form check. Returns { ok, topic, details } or { ok: false, error }. */
export function checkRequest({ topic, details } = {}) {
  const t = String(topic || '');
  if (!TOPICS.includes(t)) return { ok: false, error: 'Choose a topic.' };
  const d = String(details || '').replace(/\r\n/g, '\n').trim();
  if (d.length < DETAILS_MIN) return { ok: false, error: `Describe your question in at least ${DETAILS_MIN} characters, so the consultant can prepare.` };
  if (d.length > DETAILS_MAX) return { ok: false, error: `Keep your question under ${DETAILS_MAX} characters.` };
  return { ok: true, topic: t, details: d };
}

/** IST date (YYYY-MM-DD) and time (HH:MM) to a UTC ISO string, or null if invalid. */
export function istToUtc(date, time) {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
  const tm = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(time || '').trim());
  if (!dm || !tm) return null;
  const ms = Date.UTC(+dm[1], +dm[2] - 1, +dm[3], +tm[1], +tm[2]) - IST_OFFSET_MIN * 60000;
  const d = new Date(ms);
  // Reject dates like 2026-02-31 that Date.UTC rolls over.
  const back = new Date(ms + IST_OFFSET_MIN * 60000);
  if (back.getUTCFullYear() !== +dm[1] || back.getUTCMonth() !== +dm[2] - 1 || back.getUTCDate() !== +dm[3]) return null;
  return d.toISOString();
}

/** UTC ISO string to { date: 'YYYY-MM-DD', time: 'HH:MM' } in IST. */
export function utcToIst(iso) {
  const d = new Date(new Date(iso).getTime() + IST_OFFSET_MIN * 60000);
  return { date: d.toISOString().slice(0, 10), time: d.toISOString().slice(11, 16) };
}

/** "Tue 15 Dec 2026, 10:00 IST" */
export function fmtIst(iso) {
  const d = new Date(new Date(iso).getTime() + IST_OFFSET_MIN * 60000);
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()];
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
  return `${day} ${d.getUTCDate()} ${mon} ${d.getUTCFullYear()}, ${d.toISOString().slice(11, 16)} IST`;
}

/**
 * Slot start times for a weekly pattern: every listed IST time on each chosen weekday (0 = Sunday)
 * between two dates, inclusive. Returns sorted UTC ISO strings, at most `max`.
 */
export function expandPattern({ from, to, weekdays = [1, 2, 3, 4, 5], times = [] } = {}, max = 200) {
  const out = [];
  const start = istToUtc(from, '00:00'), end = istToUtc(to, '00:00');
  if (!start || !end || end < start) return out;
  const clean = [...new Set(times.map((t) => String(t).trim()).filter(Boolean))].sort();
  for (let ms = Date.parse(start); ms <= Date.parse(end); ms += 86400000) {
    const { date } = utcToIst(new Date(ms).toISOString());
    const wd = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (!weekdays.includes(wd)) continue;
    for (const t of clean) {
      const iso = istToUtc(date, t);
      if (iso) out.push(iso);
      if (out.length >= max) return out.sort();
    }
  }
  return out.sort();
}

/** Can a slot starting at `startsAt` still be booked at `now`? */
export const bookable = (startsAt, now = new Date(), c = CONSULT) => Date.parse(startsAt) - now.getTime() >= c.leadHours * 3600000;

/**
 * What happens when the visitor cancels a paid booking at `now`:
 * 'full_refund' at least cancelHours before the start, 'no_refund' after that, 'too_late' once it started.
 */
export function cancelOutcome(startsAt, now = new Date(), c = CONSULT) {
  const ms = Date.parse(startsAt) - now.getTime();
  if (ms <= 0) return 'too_late';
  return ms >= c.cancelHours * 3600000 ? 'full_refund' : 'no_refund';
}

const icsDate = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** iCalendar (RFC 5545) file for one booking, so the visitor can add it to any calendar. */
export function icsFor({ id, startsAt, minutes = CONSULT.minutes, title, description = '', location = '' }, now = new Date()) {
  const end = new Date(Date.parse(startsAt) + minutes * 60000).toISOString();
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//QMS Tools by Flow360//Consultation//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT', `UID:${id}@qmstools.flow360.tech`, `DTSTAMP:${icsDate(now.toISOString())}`,
    `DTSTART:${icsDate(startsAt)}`, `DTEND:${icsDate(end)}`, `SUMMARY:${icsText(title)}`,
    `DESCRIPTION:${icsText(description)}`, ...(location ? [`LOCATION:${icsText(location)}`] : []),
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.join('\r\n') + '\r\n';
}

/**
 * Google Calendar "create event" link with the booker as a guest. The admin opens it, adds Google
 * Meet with one click and saves; Google then emails the invitation, so no email service is needed.
 */
export function googleCalendarUrl({ startsAt, minutes = CONSULT.minutes, title, details = '', guest = '', location = '' }) {
  const end = new Date(Date.parse(startsAt) + minutes * 60000).toISOString();
  const q = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${icsDate(startsAt)}/${icsDate(end)}`, details, ctz: 'Asia/Kolkata' });
  if (guest) q.set('add', guest);
  if (location) q.set('location', location);
  return `https://calendar.google.com/calendar/render?${q}`;
}

/** Meeting links the admin may save: https only, Google Meet, Zoom, Teams or Jitsi. */
export function cleanMeetLink(s) {
  const v = String(s || '').trim();
  if (!v) return '';
  let u; try { u = new URL(v); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const ok = ['meet.google.com', 'zoom.us', 'teams.microsoft.com', 'teams.live.com', 'meet.jit.si'];
  return ok.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`)) ? u.toString() : null;
}

export const STATUS_TEXT = {
  held: 'Waiting for payment',
  paid: 'Confirmed',
  done: 'Completed',
  refund_due: 'Cancelled, refund in progress',
  refunded: 'Cancelled and refunded',
  cancelled: 'Cancelled',
  expired: 'Not paid in time',
};
