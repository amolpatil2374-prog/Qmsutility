// Supplier on-time delivery (OTD), in-full and OTIF, by delivery line or by quantity.
// Count and quantity methods, with the early-delivery example: Oracle PeopleSoft eSupplier
//   "On-Time Metric" https://docs.oracle.com/en/applications/peoplesoft/financials-and-supply-chain-management/9.2.056/peoplesoft-esupplier-connection/time-metric.html
// In-full at case, line and order level: McKinsey, "Defining on-time, in-full in the consumer sector"
//   https://mckinsey.com/~/media/McKinsey/Business%20Functions/Operations/Our%20Insights/Defining%20ontime%20infull%20in%20the%20consumer%20sector/Defining-on-time-in-full-in-the-consumer-sector.pdf
// A delivery is on time when it arrives within [due - earlyDays, due + lateDays].

const DAY = 86400000;

// Accepts yyyy-mm-dd, dd-mm-yyyy, dd/mm/yyyy, dd.mm.yyyy (day first, as used in India and Europe)
// and Excel serial day numbers.
export function parseDate(s) {
  const t = String(s ?? '').trim();
  if (!t) return null;
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return utc(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})$/);
  if (m) return utc(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  if (/^\d{5}(\.\d+)?$/.test(t)) return Math.round((Math.floor(+t) - 25569) * DAY);
  return null;
}
function utc(y, mo, d) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const ms = Date.UTC(y, mo - 1, d);
  const dt = new Date(ms);
  return dt.getUTCMonth() === mo - 1 ? ms : null;
}

export function classify(dueMs, receivedMs, { earlyDays = 0, lateDays = 0 } = {}) {
  const diff = Math.round((receivedMs - dueMs) / DAY);
  if (diff < -earlyDays) return { status: 'early', days: diff };
  if (diff > lateDays) return { status: 'late', days: diff };
  return { status: 'on time', days: diff };
}

const pct = (a, b) => (b > 0 ? a / b : null);

// lines: [{ supplier, order, due, received, ordered, receivedQty, rejected }]
// Dates are ms (from parseDate). Quantities may be null when not tracked.
export function summarize(lines, opts = {}) {
  const groups = new Map();
  const total = blank('All suppliers');
  for (const l of lines) {
    const c = classify(l.due, l.received, opts);
    const key = l.supplier || '(no supplier)';
    if (!groups.has(key)) groups.set(key, blank(key));
    for (const g of [groups.get(key), total]) add(g, l, c);
  }
  const finish = (g) => ({
    ...g,
    otd: pct(g.onTime, g.lines),
    earlyRate: pct(g.early, g.lines),
    lateRate: pct(g.late, g.lines),
    otdQty: g.qtyTracked ? pct(g.qtyOnTime, g.qtyReceived) : null,
    inFull: g.fullTracked ? pct(g.inFullLines, g.fullTracked) : null,
    otif: g.fullTracked ? pct(g.otifLines, g.fullTracked) : null,
    ppm: g.rejTracked ? (g.rejected / g.rejBase) * 1e6 : null,
    avgDaysLate: g.late ? g.daysLate / g.late : 0,
  });
  return { suppliers: [...groups.values()].map(finish).sort((a, b) => (a.otd ?? 0) - (b.otd ?? 0)), total: finish(total) };
}
function blank(name) {
  return { name, lines: 0, onTime: 0, early: 0, late: 0, daysLate: 0, qtyTracked: 0, qtyReceived: 0, qtyOnTime: 0,
    fullTracked: 0, inFullLines: 0, otifLines: 0, rejTracked: 0, rejected: 0, rejBase: 0 };
}
function add(g, l, c) {
  g.lines++;
  if (c.status === 'on time') g.onTime++; else if (c.status === 'early') g.early++; else { g.late++; g.daysLate += c.days; }
  if (Number.isFinite(l.receivedQty)) {
    g.qtyTracked++; g.qtyReceived += l.receivedQty;
    if (c.status === 'on time') g.qtyOnTime += l.receivedQty;
  }
  if (Number.isFinite(l.ordered) && Number.isFinite(l.receivedQty)) {
    g.fullTracked++;
    const full = l.receivedQty >= l.ordered;
    if (full) g.inFullLines++;
    if (full && c.status === 'on time') g.otifLines++;
  }
  if (Number.isFinite(l.rejected) && Number.isFinite(l.receivedQty) && l.receivedQty > 0) {
    g.rejTracked++; g.rejected += l.rejected; g.rejBase += l.receivedQty;
  }
}

// In-full at three levels, for one order with several lines: by quantity, by line and by order.
export function inFullLevels(orderLines) {
  const ordered = orderLines.reduce((a, l) => a + l.ordered, 0);
  const delivered = orderLines.reduce((a, l) => a + Math.min(l.delivered, l.ordered), 0);
  const fullLines = orderLines.filter((l) => l.delivered >= l.ordered).length;
  return { quantity: delivered / ordered, line: fullLines / orderLines.length, order: fullLines === orderLines.length ? 1 : 0 };
}
