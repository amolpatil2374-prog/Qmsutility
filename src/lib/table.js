// CSV parsing and writing, and compare / de-duplicate for tables. Runs in the browser.
// CSV rules: RFC 4180, "Common Format and MIME Type for CSV Files", section 2
//   https://www.rfc-editor.org/rfc/rfc4180#section-2
// (fields may be wrapped in double quotes; quoted fields may hold the delimiter, line breaks
// and doubled double quotes). Semicolon and tab delimiters are also accepted, because
// Excel uses a semicolon in locales where the comma is the decimal separator.

const DELIMS = [',', ';', '\t', '|'];

export function detectDelimiter(text) {
  const sample = text.slice(0, 20000);
  const counts = Object.fromEntries(DELIMS.map((d) => [d, 0]));
  let inQ = false;
  let lines = 0;
  for (let i = 0; i < sample.length && lines < 20; i++) {
    const ch = sample[i];
    if (ch === '"') inQ = !inQ;
    else if (!inQ && ch === '\n') lines++;
    else if (!inQ && ch in counts) counts[ch]++;
  }
  let best = ',';
  for (const d of DELIMS) if (counts[d] > counts[best]) best = d;
  return best;
}

export function parseCsv(text, delimiter = null) {
  text = String(text).replace(/^﻿/, '');
  const d = delimiter || detectDelimiter(text);
  const rows = [];
  let row = [], field = '', i = 0, inQ = false, quoted = false;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQ = false; i++; continue;
      }
      field += ch; i++; continue;
    }
    if (ch === '"' && field === '' && !quoted) { inQ = true; quoted = true; i++; continue; }
    if (ch === d) { row.push(field); field = ''; quoted = false; i++; continue; }
    if (ch === '\r' || ch === '\n') {
      row.push(field); rows.push(row); row = []; field = ''; quoted = false;
      i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    field += ch; i++;
  }
  if (field !== '' || row.length || quoted) { row.push(field); rows.push(row); }
  return { rows, delimiter: d };
}

export function toCsv(rows, delimiter = ',') {
  return rows.map((r) => r.map((v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\r\n;\t|]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(delimiter)).join('\r\n') + '\r\n';
}

const isBlankRow = (r) => !r || r.every((v) => String(v ?? '').trim() === '');

// Turns raw rows into { headers, rows: [{ n, cells }] } where n is the row number in the file
// (header = first non-blank row). Blank rows are skipped. Headers are made unique.
export function toTable(raw) {
  let h = 0;
  while (h < raw.length && isBlankRow(raw[h])) h++;
  if (h >= raw.length) return { headers: [], rows: [] };
  const width = raw.slice(h).reduce((m, r) => Math.max(m, r ? r.length : 0), 0);
  const seen = new Map();
  const headers = [];
  for (let c = 0; c < width; c++) {
    let name = String(raw[h][c] ?? '').trim() || `Column ${c + 1}`;
    const k = name.toLowerCase();
    if (seen.has(k)) { const cnt = seen.get(k) + 1; seen.set(k, cnt); name = `${name} (${cnt})`; } else seen.set(k, 1);
    headers.push(name);
  }
  const rows = [];
  for (let r = h + 1; r < raw.length; r++) {
    if (isBlankRow(raw[r])) continue;
    const cells = [];
    for (let c = 0; c < width; c++) cells.push(String(raw[r][c] ?? ''));
    rows.push({ n: r + 1, cells });
  }
  return { headers, rows };
}

export function normalizer({ trim = true, ignoreCase = false } = {}) {
  return (v) => {
    let s = String(v ?? '');
    if (trim) s = s.trim().replace(/\s+/g, ' ');
    if (ignoreCase) s = s.toLowerCase();
    return s;
  };
}

const SEP = '\u0001';
const keyFn = (idxs, norm) => (cells) => idxs.map((i) => norm(cells[i])).join(SEP);

function resolve(headers, names) {
  return names.map((name) => {
    const i = headers.indexOf(name);
    if (i < 0) throw new Error(`Column "${name}" not found`);
    return i;
  });
}

// Compare table A (old / reference) with table B (new). Columns are matched by header name.
// With key columns, rows are matched by key and changed cells are listed.
// Without key columns, whole rows are compared (as a multiset over the shared columns).
export function compareTables(A, B, { keys = [], trim = true, ignoreCase = false } = {}) {
  const norm = normalizer({ trim, ignoreCase });
  const common = A.headers.filter((h) => B.headers.includes(h));
  if (!common.length) throw new Error('The two files have no column names in common. Check that both have a header row.');
  for (const k of keys) if (!common.includes(k)) throw new Error(`Key column "${k}" must exist in both files`);
  const onlyInAColumns = A.headers.filter((h) => !B.headers.includes(h));
  const onlyInBColumns = B.headers.filter((h) => !A.headers.includes(h));
  const ia = resolve(A.headers, common), ib = resolve(B.headers, common);
  const useKeys = keys.length ? keys : common;
  const ka = keyFn(resolve(A.headers, useKeys), norm), kb = keyFn(resolve(B.headers, useKeys), norm);

  const bIndex = new Map();
  for (const row of B.rows) {
    const k = kb(row.cells);
    if (!bIndex.has(k)) bIndex.set(k, []);
    bIndex.get(k).push(row);
  }
  const countKeys = (rows, f) => { const m = new Map(); for (const r of rows) { const k = f(r.cells); m.set(k, (m.get(k) || 0) + 1); } return m; };
  const dupA = [...countKeys(A.rows, ka).values()].filter((c) => c > 1).length;
  const dupB = [...bIndex.values()].filter((l) => l.length > 1).length;

  const onlyA = [], changed = [];
  let same = 0;
  const used = new Set();
  for (const ra of A.rows) {
    const list = bIndex.get(ka(ra.cells));
    const rb = list && list.find((r) => !used.has(r));
    if (!rb) { onlyA.push(ra); continue; }
    used.add(rb);
    if (!keys.length) { same++; continue; }
    const diffs = [];
    common.forEach((h, j) => {
      if (keys.includes(h)) return;
      const va = ra.cells[ia[j]], vb = rb.cells[ib[j]];
      if (norm(va) !== norm(vb)) diffs.push({ column: h, a: va, b: vb });
    });
    if (diffs.length) changed.push({ a: ra, b: rb, key: useKeys.map((k) => ra.cells[A.headers.indexOf(k)]), diffs });
    else same++;
  }
  const onlyB = B.rows.filter((r) => !used.has(r));
  return { common, onlyInAColumns, onlyInBColumns, keys: useKeys, keyed: keys.length > 0, onlyA, onlyB, changed, same, duplicateKeysA: dupA, duplicateKeysB: dupB };
}

// Groups rows that share the same values in the chosen columns (all columns if none chosen).
export function findDuplicates(T, { keys = [], trim = true, ignoreCase = false } = {}) {
  const norm = normalizer({ trim, ignoreCase });
  const useKeys = keys.length ? keys : T.headers;
  const kf = keyFn(resolve(T.headers, useKeys), norm);
  const groups = new Map();
  for (const row of T.rows) {
    const k = kf(row.cells);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(row);
  }
  const dupGroups = [...groups.values()].filter((g) => g.length > 1);
  const unique = [...groups.values()].map((g) => g[0]).sort((x, y) => x.n - y.n);
  return {
    keys: useKeys,
    groups: dupGroups,
    duplicateRows: dupGroups.reduce((a, g) => a + g.length - 1, 0),
    rowsInDuplicateGroups: dupGroups.reduce((a, g) => a + g.length, 0),
    unique,
  };
}
