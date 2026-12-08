// Calibration due-date register. Kept in this browser (localStorage); synced to the account only for signed-in users (src/lib/sync.js).
// Due date = last calibration date + interval. Month intervals land on the same day of the month, like
// Excel's EDATE; when that day does not exist, the last day of the month is used (31 Jan + 1 month = 28/29 Feb).

export const STORAGE_KEY = 'qmstools.calibration.v1';
export const MAX_ITEMS = 2000;

// ---------- dates (all as YYYY-MM-DD strings, computed in UTC to avoid time-zone shifts) ----------
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
export function parseDate(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number' && Number.isFinite(v) && v > 59 && v < 2958466) { // Excel serial date (1900 system)
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  if (/^\d{5}(\.\d+)?$/.test(s)) return parseDate(Math.floor(+s)); // Excel serial read as text
  let m = s.match(ISO);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/); // day first (DD/MM/YYYY), as used in India and the UK
  if (m) return valid(+m[3], +m[2], +m[1]);
  m = s.match(/^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[\s,-]*(\d{2,4})$/); // 15-Jan-2026, 15 Jan 26
  if (m) { const mon = 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[2].toLowerCase()) / 3 + 1; const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return mon >= 1 ? valid(y, mon, +m[1]) : null; }
  return null;
}
function valid(y, mo, d) {
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
}
const toUTC = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const daysBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / 86400000);
export function addDays(iso, n) { return new Date(toUTC(iso) + n * 86400000).toISOString().slice(0, 10); }
export function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

// interval: { n, unit: 'months'|'days'|'weeks'|'years' }
export function parseInterval(v, defaultUnit = 'months') {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v > 0 && Number.isInteger(v) ? { n: v, unit: defaultUnit } : null;
  const m = String(v).trim().toLowerCase().match(/^(\d+)\s*(d|days?|w|wks?|weeks?|m|mo|mths?|months?|y|yrs?|years?)?$/);
  if (!m || +m[1] <= 0) return null;
  const u = m[2] || defaultUnit[0];
  return { n: +m[1], unit: u[0] === 'd' ? 'days' : u[0] === 'w' ? 'weeks' : u[0] === 'y' ? 'years' : 'months' };
}
export function dueDate(last, interval) {
  if (!last || !interval) return null;
  if (interval.unit === 'days') return addDays(last, interval.n);
  if (interval.unit === 'weeks') return addDays(last, 7 * interval.n);
  if (interval.unit === 'years') return addMonths(last, 12 * interval.n);
  return addMonths(last, interval.n);
}
export const intervalText = (i) => (i ? `${i.n} ${i.n === 1 ? i.unit.replace(/s$/, '') : i.unit}` : '');

// ---------- status ----------
// status: 'overdue' (due before today), 'due' (within warnDays), 'ok', 'inactive' (out of use), 'incomplete'
export function assess(item, today, warnDays = 30) {
  if (item.inactive) return { ...item, due: dueDate(item.last, item.interval), status: 'inactive', days: null };
  const due = dueDate(item.last, item.interval);
  if (!due) return { ...item, due: null, status: 'incomplete', days: null };
  const days = daysBetween(today, due);
  return { ...item, due, days, status: days < 0 ? 'overdue' : days <= warnDays ? 'due' : 'ok' };
}
const ORDER = { overdue: 0, due: 1, incomplete: 2, ok: 3, inactive: 4 };
export function register(items, today, warnDays = 30) {
  const rows = items.map((it) => assess(it, today, warnDays))
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || (a.due && b.due ? (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) : a.due ? -1 : b.due ? 1 : 0) || String(a.id).localeCompare(String(b.id)));
  const count = (s) => rows.filter((r) => r.status === s).length;
  const active = rows.filter((r) => r.status !== 'inactive');
  const months = {};
  active.forEach((r) => { if (r.due) { const k = r.due.slice(0, 7); months[k] = (months[k] || 0) + 1; } });
  return { rows, total: items.length, active: active.length, overdue: count('overdue'), due: count('due'), ok: count('ok'), incomplete: count('incomplete'), inactive: count('inactive'),
    onTime: active.length ? (active.length - count('overdue') - count('incomplete')) / active.length : null, months };
}

// ---------- items and import ----------
const str = (v, max = 120) => (v === null || v === undefined ? '' : String(v).trim().slice(0, max));
export function cleanItem(it, defaultUnit = 'months') {
  if (!it || typeof it !== 'object') return null;
  const interval = it.interval && typeof it.interval === 'object' ? parseInterval(`${it.interval.n} ${it.interval.unit}`) : parseInterval(it.interval, defaultUnit);
  const out = { id: str(it.id, 40), name: str(it.name), location: str(it.location, 60), owner: str(it.owner, 60), range: str(it.range, 60), lab: str(it.lab, 80), certificate: str(it.certificate, 60),
    last: parseDate(it.last), interval, inactive: !!it.inactive && !/^(no|false|0|active)$/i.test(String(it.inactive)) };
  return out.id || out.name ? out : null;
}

const HEADERS = {
  id: /^(id|asset|tag|instrument (id|no)|gauge (id|no)|equipment (id|no)|sr\.? ?no|serial|code)/i,
  name: /^(name|description|instrument|gauge|equipment|item)/i,
  location: /^(location|area|department|dept|line|section)/i,
  owner: /^(owner|responsible|user|custodian)/i,
  range: /^(range|least count|resolution|size)/i,
  lab: /^(lab|agency|calibrated by|vendor|supplier)/i,
  certificate: /^(cert|certificate)/i,
  last: /^(last|calibration date|cal\.? date|calibrated on|date of cal|done on)/i,
  interval: /^(interval|frequency|freq|period|cycle)/i,
  due: /^(due|next)/i,
  inactive: /^(status|inactive|in use)/i,
};
// rows: array of arrays (first row = headers). Due dates without an interval give the interval in days.
export function importRows(rows, defaultUnit = 'months') {
  if (!rows.length) return { items: [], skipped: 0, mapped: {} };
  const head = rows[0].map((h) => str(h).toLowerCase());
  const mapped = {};
  for (const [k, re] of Object.entries(HEADERS)) { const i = head.findIndex((h, j) => re.test(h) && !Object.values(mapped).includes(j)); if (i >= 0) mapped[k] = i; }
  const items = [];
  let skipped = 0;
  for (const r of rows.slice(1)) {
    if (!r.some((c) => str(c))) continue;
    const get = (k) => (mapped[k] === undefined ? '' : r[mapped[k]]);
    const status = str(get('inactive')).toLowerCase();
    const raw = { id: get('id'), name: get('name'), location: get('location'), owner: get('owner'), range: get('range'), lab: get('lab'), certificate: get('certificate'), last: get('last'), interval: get('interval'),
      inactive: /scrap|out of (use|service)|inactive|retired|not in use/.test(status) };
    let it = cleanItem(raw, defaultUnit);
    if (it && !it.interval && it.last) { const due = parseDate(get('due')); if (due && due > it.last) it = { ...it, interval: { n: daysBetween(it.last, due), unit: 'days' } }; }
    if (it) items.push(it); else skipped++;
  }
  return { items, skipped, mapped };
}

// iCalendar file with one all-day event per due date, to load reminders into Outlook or Google Calendar.
export function toICS(rows, stamp = new Date().toISOString()) {
  const esc = (s) => String(s).replace(/[\\;,]/g, (c) => '\\' + c).replace(/\r?\n/g, '\\n');
  const d = (iso) => iso.replace(/-/g, '');
  const ts = stamp.replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//QMS Tools by Flow360//Calibration tracker//EN', 'CALSCALE:GREGORIAN'];
  rows.filter((r) => r.due && r.status !== 'inactive').forEach((r, i) => {
    lines.push('BEGIN:VEVENT', `UID:cal-${d(r.due)}-${i}-${esc(r.id || r.name).replace(/[^A-Za-z0-9-]/g, '')}@qmstools.flow360.tech`, `DTSTAMP:${ts}`, `DTSTART;VALUE=DATE:${d(r.due)}`, `DTEND;VALUE=DATE:${d(addDays(r.due, 1))}`,
      `SUMMARY:${esc(`Calibration due: ${r.id}${r.name ? ' ' + r.name : ''}`)}`, `DESCRIPTION:${esc(`Last calibrated ${r.last}. Interval ${intervalText(r.interval)}.${r.location ? ' Location ' + r.location + '.' : ''}`)}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Calibration due', 'TRIGGER:-P7D', 'END:VALARM', 'END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

export function createStore(storage = (() => { try { return globalThis.localStorage || null; } catch { return null; } })()) {
  let items = [];
  try { const raw = storage && storage.getItem(STORAGE_KEY); if (raw) items = (JSON.parse(raw).items || []).map((x) => cleanItem(x)).filter(Boolean); } catch { /* start empty */ }
  const persist = () => { if (!storage) return false; try { storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, items })); return true; } catch { return false; } };
  return {
    items: () => items.map((x) => ({ ...x })),
    set(list) { items = list.map((x) => cleanItem(x)).filter(Boolean).slice(0, MAX_ITEMS); return persist(); },
    available: () => !!storage,
  };
}
