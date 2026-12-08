// Minimal .xlsx reader and writer that runs entirely in the browser (no library, no upload).
// File format: ECMA-376 Office Open XML, SpreadsheetML part. Zip container: PKWARE APPNOTE.
// Reading needs DecompressionStream('deflate-raw') (Chrome 80+, Edge 80+, Firefox 113+, Safari 16.4+).
// Writing uses uncompressed (stored) zip entries, so it is synchronous and needs no compression.

const enc = new TextEncoder();
const dec = new TextDecoder();

// ---------- CRC-32 ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---------- Zip ----------
export function zipStore(files) {
  // files: [{ name, data: Uint8Array | string }]
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true); local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true); local.setUint32(22, data.length, true); local.setUint16(26, name.length, true);
    chunks.push(new Uint8Array(local.buffer), name, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true);
    cd.setUint32(16, crc, true); cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true);
    cd.setUint16(28, name.length, true); cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((a, c) => a + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const parts = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let p = 0;
  for (const c of parts) { out.set(c, p); p += c.length; }
  return out;
}

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function unzip(buffer) {
  const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('This is not a valid .xlsx file (zip directory not found)');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = {};
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Damaged .xlsx file');
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    files[name] = { method, raw: u8.subarray(start, start + csize) };
    p += 46 + nlen + xlen + clen;
  }
  return {
    names: Object.keys(files),
    async text(name) {
      const f = files[name];
      if (!f) return null;
      if (f.method === 0) return dec.decode(f.raw);
      if (f.method === 8) return dec.decode(await inflateRaw(f.raw));
      throw new Error(`Unsupported compression in ${name}`);
    },
  };
}

// ---------- XML helpers ----------
export function xmlEscape(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
    // Characters that are not allowed in XML 1.0.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '');
}
export function xmlUnescape(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()];
  });
}
const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? xmlUnescape(m[1]) : null;
};
// Text of all <t> elements inside a fragment (handles rich-text runs; ignores phonetic <rPh> runs).
const textOf = (frag) => {
  const clean = frag.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  for (const m of clean.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)) out += m[1] ? xmlUnescape(m[1]) : '';
  return out;
};

export function colIndex(ref) {
  const letters = ref.match(/^[A-Z]+/i)[0].toUpperCase();
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
export function colName(i) {
  let s = '';
  for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
function isDateFormat(code) {
  const c = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
  return /[dmyhs]/i.test(c) && !/^general$/i.test(c);
}
// Excel serial date (1900 system) to ISO text.
// Serials below 61 are shifted by a day because Excel treats 1900 as a leap year.
export function serialToIso(serial, date1904 = false) {
  if (!date1904 && serial >= 1 && serial < 61) serial += 1;
  const ms = Math.round((serial - (date1904 ? -1462 : 0) - 25569) * 86400000);
  const iso = new Date(ms).toISOString();
  const frac = serial % 1;
  if (Math.abs(frac) < 1e-9) return iso.slice(0, 10);
  if (serial < 1) return iso.slice(11, 19);
  return iso.slice(0, 10) + ' ' + iso.slice(11, 19);
}

// ---------- Reader ----------
// Returns { sheets: [{ name, rows: string[][] }] }. All cell values are returned as text,
// numbers as they are stored (no display formatting), dates as ISO yyyy-mm-dd.
export async function readXlsx(buffer, { maxRows = 200000 } = {}) {
  const zip = await unzip(buffer);
  const wb = await zip.text('xl/workbook.xml');
  if (!wb) throw new Error('This file has no workbook. Is it an .xlsx file saved from Excel?');
  const date1904 = /<workbookPr\b[^>]*date1904="(1|true)"/.test(wb);
  const relsXml = (await zip.text('xl/_rels/workbook.xml.rels')) || '';
  const rels = {};
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) rels[attr(m[0], 'Id')] = attr(m[0], 'Target');

  const shared = [];
  const sst = await zip.text('xl/sharedStrings.xml');
  if (sst) for (const m of sst.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)) shared.push(m[1] ? textOf(m[1]) : '');

  const dateStyles = new Set();
  const styles = await zip.text('xl/styles.xml');
  if (styles) {
    const custom = {};
    for (const m of styles.matchAll(/<numFmt\b[^>]*>/g)) custom[attr(m[0], 'numFmtId')] = attr(m[0], 'formatCode') || '';
    const xfs = (styles.match(/<cellXfs\b[\s\S]*?<\/cellXfs>/) || [''])[0];
    let i = 0;
    for (const m of xfs.matchAll(/<xf\b[^>]*>/g)) {
      const id = Number(attr(m[0], 'numFmtId') || 0);
      if (BUILTIN_DATE_FORMATS.has(id) || (custom[id] !== undefined && isDateFormat(custom[id]))) dateStyles.add(i);
      i++;
    }
  }

  const sheets = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = attr(m[0], 'name');
    const rid = attr(m[0], 'r:id');
    let target = rels[rid];
    if (!target) continue;
    target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    const xml = await zip.text(target);
    if (xml === null) continue;
    const rows = [];
    for (const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const rAttr = (rm[1].match(/\sr="(\d+)"/) || [])[1];
      const rIdx = rAttr ? Number(rAttr) - 1 : rows.length;
      if (rIdx >= maxRows) break;
      const row = [];
      let next = 0;
      for (const cm of (rm[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const a = cm[1];
        const ref = (a.match(/\sr="([A-Z]+)\d+"/i) || [])[1];
        const ci = ref ? colIndex(ref) : next;
        next = ci + 1;
        const t = (a.match(/\st="(\w+)"/) || [])[1] || 'n';
        const s = Number((a.match(/\ss="(\d+)"/) || [])[1] || 0);
        const inner = cm[2] || '';
        const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        let val = '';
        if (t === 's') val = v === undefined ? '' : shared[Number(v)] ?? '';
        else if (t === 'inlineStr') val = textOf(inner);
        else if (t === 'b') val = v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : '';
        else if (v !== undefined) {
          val = xmlUnescape(v);
          if (t === 'n' && dateStyles.has(s) && val !== '' && Number.isFinite(Number(val))) val = serialToIso(Number(val), date1904);
        }
        row[ci] = val;
      }
      for (let i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = '';
      rows[rIdx] = row;
    }
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    sheets.push({ name, rows });
  }
  if (!sheets.length) throw new Error('No worksheets found in this file');
  return { sheets };
}

// ---------- Writer ----------
// Branded, formatted workbooks: title band, styled headers, borders, number formats, frozen
// header rows, filters, print setup, and optional native Excel line charts (DrawingML).
export function safeSheetName(name, used = new Set()) {
  let base = String(name || 'Sheet').replace(/[\[\]:*?\/\\]/g, ' ').trim().slice(0, 31) || 'Sheet';
  let n = base, i = 2;
  while (used.has(n.toLowerCase())) { const suf = ` (${i++})`; n = base.slice(0, 31 - suf.length) + suf; }
  used.add(n.toLowerCase());
  return n;
}

// Cell style ids (index into cellXfs below).
export const S = {
  normal: 0, header: 1, wrap: 2, section: 3, title: 4, subtitle: 5, text: 6, int: 7, dec2: 8, pct: 9, dec3: 10,
  date: 11, label: 12, good: 13, bad: 14, dec4: 15, warn: 16, total: 17, pct2: 18, note: 19,
};
export const FORMAT = { text: S.text, wrap: S.wrap, int: S.int, dec2: S.dec2, dec3: S.dec3, dec4: S.dec4, pct: S.pct, pct2: S.pct2, date: S.date };
const TONES = [[6, 5], [7, 6], [1, 7]]; // good, bad, warn: [fontId, fillId]
const TONE_NAMES = ['good', 'bad', 'warn'];
const TONE_FORMATS = [0, 164, 165, 166, 167, 168, 169, 170];
const TONE_KEYS = ['text', 'int', 'dec2', 'pct', 'dec3', 'date', 'dec4', 'pct2'];
// Style id for a coloured cell that keeps its number format, e.g. toneStyle('bad', 'pct').
export function toneStyle(tone, fmt = 'text') {
  const t = TONE_NAMES.indexOf(tone), f = Math.max(0, TONE_KEYS.indexOf(fmt === 'wrap' ? 'text' : fmt));
  return t < 0 ? (FORMAT[fmt] ?? S.text) : 20 + t * TONE_FORMATS.length + f;
}
const DATE_TONES = TONE_NAMES.map((t) => toneStyle(t, 'date'));
const BRAND = { navy: '12103A', accent: '4F46E5', soft: 'EEEDFF', ink: '171531', muted: '6B6A85', line: 'D6D5E3' };

const STYLES_XML = (() => {
  const font = (o = {}) => `<font>${o.b ? '<b/>' : ''}${o.i ? '<i/>' : ''}<sz val="${o.sz || 11}"/><color rgb="FF${o.color || BRAND.ink}"/><name val="Calibri"/><family val="2"/></font>`;
  const fonts = [font(), font({ b: 1 }), font({ b: 1, sz: 16, color: 'FFFFFF' }), font({ sz: 10, color: BRAND.muted }), font({ b: 1, color: 'FFFFFF' }),
    font({ b: 1, sz: 13, color: BRAND.navy }), font({ b: 1, color: '0F8A5F' }), font({ b: 1, color: 'C0362C' }), font({ i: 1, sz: 9, color: BRAND.muted })];
  const fill = (rgb) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>',
    fill(BRAND.navy), fill(BRAND.accent), fill(BRAND.soft), fill('E7F6EF'), fill('FDECEA'), fill('FFF5E5'), fill('F6F6FB')];
  const side = (n) => `<${n} style="thin"><color rgb="FF${BRAND.line}"/></${n}>`;
  const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>', `<border>${side('left')}${side('right')}${side('top')}${side('bottom')}<diagonal/></border>`];
  const numFmts = { 164: '#,##0', 165: '0.00', 166: '0.0%', 167: '0.000', 168: 'yyyy-mm-dd', 169: '0.0000', 170: '0.00%' };
  const xf = (numFmt, fontId, fillId, borderId, align = '') =>
    `<xf numFmtId="${numFmt}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${numFmt ? ' applyNumberFormat="1"' : ''}${fontId ? ' applyFont="1"' : ''}${fillId ? ' applyFill="1"' : ''}${borderId ? ' applyBorder="1"' : ''}${align ? ` applyAlignment="1">${align}</xf>` : '/>'}`;
  const top = '<alignment vertical="top"/>', wrapTop = '<alignment vertical="top" wrapText="1"/>';
  const xfs = [
    xf(0, 0, 0, 0),                                                     // 0 normal
    xf(0, 4, 3, 1, '<alignment vertical="center" wrapText="1"/>'),     // 1 header
    xf(0, 0, 0, 1, wrapTop),                                            // 2 wrap
    xf(0, 5, 0, 0),                                                     // 3 section
    xf(0, 2, 2, 0, '<alignment vertical="center" indent="1"/>'),       // 4 title
    xf(0, 3, 0, 0),                                                     // 5 subtitle
    xf(0, 0, 0, 1, top),                                                // 6 text
    xf(164, 0, 0, 1, top), xf(165, 0, 0, 1, top), xf(166, 0, 0, 1, top), xf(167, 0, 0, 1, top), xf(168, 0, 0, 1, '<alignment horizontal="left" vertical="top"/>'), // 7-11
    xf(0, 1, 4, 1, wrapTop),                                            // 12 label
    xf(0, 6, 5, 1, top), xf(0, 7, 6, 1, top),                           // 13 good, 14 bad
    xf(169, 0, 0, 1, top), xf(0, 0, 7, 1, top), xf(0, 1, 8, 1, top), xf(170, 0, 0, 1, top), // 15 dec4, 16 warn, 17 total, 18 pct2
    xf(0, 8, 0, 0, '<alignment wrapText="1" vertical="top"/>'),         // 19 note
  ];
  // Tone variants (good / bad / warn) of each number format, appended from index 20.
  for (const [fontId, fillId] of TONES) for (const nf of TONE_FORMATS) xfs.push(xf(nf, fontId, fillId, 1, top));
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + `<numFmts count="${Object.keys(numFmts).length}">${Object.entries(numFmts).map(([id, c]) => `<numFmt numFmtId="${id}" formatCode="${xmlEscape(c)}"/>`).join('')}</numFmts>`
    + `<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders>`
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
})();

export function isoToSerial(iso) {
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 + 25569;
}

// sheet: { name, rows, styles?: number[][], header?: boolean (first row is a header),
//   widths?: number[], wrap?: boolean, merges?: string[], freezeRows?: number, autoFilter?: string,
//   landscape?: boolean, rowHeights?: {[row]: pt}, charts?: [{ title, from: [col,row], to: [col,row],
//   xRange, series: [{ name, range, color, marker?, dash? }], xTitle?, yTitle? }] }
// Branding for Pro exports: { company, site, docNo, rev, preparedBy, approvedBy, logo: { png: Uint8Array, w, h } | null }.
// Set by the page (src/lib/pro-boot.js) when Pro is active; null gives the standard QMS Tools footer.
let ACTIVE_BRAND = null;
export function setBrand(b) { ACTIVE_BRAND = b && (b.company || b.logo) ? b : null; }
export function getBrand() { return ACTIVE_BRAND; }
const footerText = (brand) => (brand && brand.company
  ? `&amp;L&amp;8${xmlEscape(brand.company.replace(/&/g, '&&'))}${brand.docNo ? xmlEscape(` · ${brand.docNo}${brand.rev ? ` rev ${brand.rev}` : ''}`) : ''}&amp;R&amp;8Page &amp;P of &amp;N`
  : '&amp;L&amp;8QMS Tools by Flow360 · qmstools.flow360.tech&amp;R&amp;8Page &amp;P of &amp;N');

function sheetXml(sh, hasDrawing, brand = null) {
  const { rows, header = false, widths, wrap = false, styles: cellStyles, merges = [], autoFilter, rowHeights = {} } = sh;
  const freezeRows = sh.freezeRows ?? (header ? 1 : 0);
  const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const cols = [];
  for (let c = 0; c < maxCols; c++) {
    let w = widths && widths[c];
    if (!w) {
      w = 8;
      for (const r of rows.slice(0, 500)) {
        const len = r[c] === null || r[c] === undefined ? 0 : Math.max(...cellText(r[c]).split('\n').map((l) => l.length));
        w = Math.max(w, Math.min(60, len + 2));
      }
    }
    cols.push(`<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`);
  }
  const body = rows.map((r, ri) => {
    const cells = (r || []).map((v, ci) => {
      const custom = cellStyles && cellStyles[ri] && cellStyles[ri][ci];
      let s = header && ri === 0 ? S.header : wrap ? S.wrap : 0;
      if (custom !== undefined && custom !== null) s = custom;
      const ref = colName(ci) + (ri + 1);
      const sa = s ? ` s="${s}"` : '';
      if (v === null || v === undefined || v === '') return s ? `<c r="${ref}"${sa}/>` : '';
      if (v && typeof v === 'object') {
        // Calculated cells are written as values only: workbooks carry results, not formulas.
        if (v.v === undefined || v.v === null || (typeof v.v === 'number' && !Number.isFinite(v.v))) { console.error('xlsx: calculated cell without a value at', ref); return s ? `<c r="${ref}"${sa}/>` : ''; }
        v = v.v;
        if (v === '') return s ? `<c r="${ref}"${sa}/>` : '';
      }
      if ((s === S.date || DATE_TONES.includes(s)) && typeof v === 'string') { const n = isoToSerial(v); if (n !== null) v = n; }
      if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${sa}><v>${v}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${sa}><is><t xml:space="preserve">${xmlEscape(v)}</t></is></c>`;
    }).join('');
    const ht = rowHeights[ri] ? ` ht="${rowHeights[ri]}" customHeight="1"` : '';
    return `<row r="${ri + 1}"${ht}>${cells}</row>`;
  }).join('');
  const pane = freezeRows ? `<pane ySplit="${freezeRows}" topLeftCell="A${freezeRows + 1}" activePane="bottomLeft" state="frozen"/>` : '';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    + '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>'
    + `<sheetViews><sheetView workbookViewId="0" showGridLines="0">${pane}</sheetView></sheetViews>`
    + '<sheetFormatPr defaultRowHeight="15"/>'
    + (cols.length ? `<cols>${cols.join('')}</cols>` : '')
    + `<sheetData>${body}</sheetData>`
    + (autoFilter ? `<autoFilter ref="${autoFilter}"/>` : '')
    + (merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '')
    + '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>'
    + `<pageSetup paperSize="9" orientation="${sh.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>`
    + `<headerFooter><oddFooter>${footerText(brand)}</oddFooter></headerFooter>`
    + (hasDrawing ? '<drawing r:id="rId1"/>' : '')
    + '</worksheet>';
}

const NS_C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rich = (t, sz = 1200, b = 1) => `<c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${sz}" b="${b}"/></a:pPr><a:r><a:rPr lang="en-US" sz="${sz}" b="${b}"/><a:t>${xmlEscape(t)}</a:t></a:r></a:p></c:rich></c:tx>`;
const axTitle = (t) => (t ? `<c:title>${rich(t, 900, 0)}<c:overlay val="0"/></c:title>` : '');
function chartXml(ch, sheetName) {
  const ref = (r) => `'${(ch.sheetRef || sheetName).replace(/'/g, "''")}'!${r}`;
  if (ch.type === 'pareto') return paretoXml(ch, ref);
  const ser = ch.series.map((s, i) => {
    const ln = `<a:ln w="${s.width || 19050}" cap="rnd"><a:solidFill><a:srgbClr val="${s.color || BRAND.accent}"/></a:solidFill>${s.dash ? '<a:prstDash val="dash"/>' : ''}<a:round/></a:ln>`;
    const marker = s.marker ? `<c:marker><c:symbol val="circle"/><c:size val="5"/><c:spPr><a:solidFill><a:srgbClr val="${s.color || BRAND.accent}"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr></c:marker>` : '<c:marker><c:symbol val="none"/></c:marker>';
    return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:v>${xmlEscape(s.name)}</c:v></c:tx><c:spPr>${ln}</c:spPr>${marker}`
      + `<c:xVal><c:numRef><c:f>${xmlEscape(ref(ch.xRange))}</c:f></c:numRef></c:xVal><c:yVal><c:numRef><c:f>${xmlEscape(ref(s.range))}</c:f></c:numRef></c:yVal><c:smooth val="0"/></c:ser>`;
  }).join('');
  const axis = (id, cross, pos, title, grid, fmt) => `<c:valAx><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/>${pos === 'l' && ch.yMin !== undefined ? `<c:min val="${ch.yMin}"/>` : ''}</c:scaling><c:delete val="0"/><c:axPos val="${pos}"/>`
    + (grid ? `<c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E4E3EE"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>` : '')
    + `${axTitle(title)}<c:numFmt formatCode="${xmlEscape(fmt || 'General')}" sourceLinked="${fmt ? 0 : 1}"/><c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/>`
    + `<c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="B9B8CC"/></a:solidFill></a:ln></c:spPr><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="800"/></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`
    + `<c:crossAx val="${cross}"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<c:chartSpace xmlns:c="${NS_C}" xmlns:a="${NS_A}" xmlns:r="${NS_R}"><c:roundedCorners val="0"/><c:chart>`
    + `<c:title>${rich(ch.title)}<c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>`
    + `<c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${ser}<c:axId val="500001"/><c:axId val="500002"/></c:scatterChart>`
    + axis(500001, 500002, 'b', ch.xTitle, false, ch.xFmt) + axis(500002, 500001, 'l', ch.yTitle, true, ch.yFmt)
    + '</c:plotArea><c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>'
    + '<c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr></c:chartSpace>';
}
// Pareto chart: bars for counts on the left axis, cumulative % line on a right axis (0-100%).
// ch: { type: 'pareto', title, catRange, barRange, cumRange, barName, cumName, yTitle }
function paretoXml(ch, ref) {
  const fill = (c) => `<c:spPr><a:solidFill><a:srgbClr val="${c}"/></a:solidFill></c:spPr>`;
  const txt = '<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="800"/></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>';
  const line = '<c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="B9B8CC"/></a:solidFill></a:ln></c:spPr>';
  const cat = `<c:cat><c:strRef><c:f>${xmlEscape(ref(ch.catRange))}</c:f></c:strRef></c:cat>`;
  const bar = `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/><c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>${xmlEscape(ch.barName || 'Count')}</c:v></c:tx>${fill(BRAND.accent)}<c:invertIfNegative val="0"/>${cat}<c:val><c:numRef><c:f>${xmlEscape(ref(ch.barRange))}</c:f></c:numRef></c:val></c:ser><c:gapWidth val="40"/><c:axId val="600001"/><c:axId val="600002"/></c:barChart>`;
  const lc = `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/><c:ser><c:idx val="1"/><c:order val="1"/><c:tx><c:v>${xmlEscape(ch.cumName || 'Cumulative %')}</c:v></c:tx><c:spPr><a:ln w="22225"><a:solidFill><a:srgbClr val="C0362C"/></a:solidFill></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="5"/><c:spPr><a:solidFill><a:srgbClr val="C0362C"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr></c:marker>${cat}<c:val><c:numRef><c:f>${xmlEscape(ref(ch.cumRange))}</c:f></c:numRef></c:val><c:smooth val="0"/></c:ser><c:marker val="1"/><c:axId val="600003"/><c:axId val="600004"/></c:lineChart>`;
  const catAx = (id, cross, del) => `<c:catAx><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="${del}"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${line}${txt}<c:crossAx val="${cross}"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`;
  const valAx = (id, cross, pos, fmt, extra, crosses, grid, title) => `<c:valAx><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/>${extra}</c:scaling><c:delete val="0"/><c:axPos val="${pos}"/>${grid ? '<c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E4E3EE"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>' : ''}${axTitle(title)}<c:numFmt formatCode="${fmt}" sourceLinked="0"/><c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>${line}${txt}<c:crossAx val="${cross}"/><c:crosses val="${crosses}"/><c:crossBetween val="between"/></c:valAx>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<c:chartSpace xmlns:c="${NS_C}" xmlns:a="${NS_A}" xmlns:r="${NS_R}"><c:roundedCorners val="0"/><c:chart>`
    + `<c:title>${rich(ch.title)}<c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>${bar}${lc}`
    + catAx(600001, 600002, 0) + valAx(600002, 600001, 'l', 'General', '<c:min val="0"/>', 'autoZero', true, ch.yTitle)
    + catAx(600003, 600004, 1) + valAx(600004, 600003, 'r', '0%', '<c:max val="1"/><c:min val="0"/>', 'max', false, '')
    + '</c:plotArea><c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>'
    + '<c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr></c:chartSpace>';
}
function drawingXml(charts, firstChartNo, pic = null) {
  const picXml = pic ? `<xdr:oneCellAnchor><xdr:from><xdr:col>${pic.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${pic.row}</xdr:row><xdr:rowOff>38100</xdr:rowOff></xdr:from><xdr:ext cx="${pic.cx}" cy="${pic.cy}"/>`
    + `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${charts.length + 2}" name="Logo"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip xmlns:r="${NS_R}" r:embed="${pic.rid}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>`
    + `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${pic.cx}" cy="${pic.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>` : '';
  const anchors = charts.map((ch, i) => `<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>${ch.from[0]}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${ch.from[1]}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>`
    + `<xdr:to><xdr:col>${ch.to[0]}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${ch.to[1]}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>`
    + `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="Chart ${firstChartNo + i}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>`
    + `<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${NS_C}"><c:chart xmlns:c="${NS_C}" xmlns:r="${NS_R}" r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="${NS_A}">${anchors}${picXml}</xdr:wsDr>`;
}

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (items) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`;

export function writeXlsx(sheets, { title = '', creator = 'QMS Tools by Flow360', brand = ACTIVE_BRAND } = {}) {
  if (!sheets.length) throw new Error('At least one sheet is needed');
  const used = new Set();
  const named = sheets.map((s) => ({ ...s, name: safeSheetName(s.name, used) }));
  const files = [];
  const overrides = [];
  let chartNo = 0, drawingNo = 0, imageNo = 0;
  named.forEach((sh, i) => {
    const charts = sh.charts || [];
    const logo = brand && brand.logo && sh.logoAt ? brand.logo : null;
    files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(sh, charts.length > 0 || !!logo, brand) });
    overrides.push([`/xl/worksheets/sheet${i + 1}.xml`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml']);
    if (!charts.length && !logo) return;
    drawingNo++;
    files.push({ name: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`, data: rels([['rId1', 'drawing', `../drawings/drawing${drawingNo}.xml`]]) });
    const drels = [];
    let pic = null;
    if (logo) {
      imageNo++;
      const rid = `rId${charts.length + 1}`;
      drels.push([rid, 'image', `../media/image${imageNo}.png`]);
      files.push({ name: `xl/media/image${imageNo}.png`, data: logo.png });
      const px = 9525, hPx = 48, wPx = Math.min(220, Math.round((hPx * logo.w) / logo.h));
      pic = { rid, col: sh.logoAt[0], row: sh.logoAt[1], cx: wPx * px, cy: Math.round((wPx * logo.h * px) / logo.w) };
    }
    files.push({ name: `xl/drawings/drawing${drawingNo}.xml`, data: drawingXml(charts, chartNo + 1, pic) });
    overrides.push([`/xl/drawings/drawing${drawingNo}.xml`, 'application/vnd.openxmlformats-officedocument.drawing+xml']);
    charts.forEach((ch, k) => {
      chartNo++;
      drels.push([`rId${k + 1}`, 'chart', `../charts/chart${chartNo}.xml`]);
      files.push({ name: `xl/charts/chart${chartNo}.xml`, data: chartXml(ch, sh.name) });
      overrides.push([`/xl/charts/chart${chartNo}.xml`, 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml']);
    });
    files.push({ name: `xl/drawings/_rels/drawing${drawingNo}.xml.rels`, data: rels(drels) });
  });
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  overrides.push(['/xl/workbook.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml'],
    ['/xl/styles.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml'],
    ['/docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml']);
  return zipStore([
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${imageNo ? '<Default Extension="png" ContentType="image/png"/>' : ''}${overrides.map(([p, t]) => `<Override PartName="${p}" ContentType="${t}"/>`).join('')}</Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
    { name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlEscape(title || named[0].name)}</dc:title><dc:creator>${xmlEscape(brand && brand.company ? brand.company : creator)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created></cp:coreProperties>` },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${named.map((s, i) => `<sheet name="${xmlEscape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${definedNames(named)}<calcPr calcId="191029"/></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: rels([...named.map((_, i) => [`rId${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`]), [`rId${named.length + 1}`, 'styles', 'styles.xml']]) },
    { name: 'xl/styles.xml', data: STYLES_XML },
    ...files,
  ]);
}
function definedNames(sheets) {
  const items = sheets.map((s, i) => (s.autoFilter ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xmlEscape(s.name.replace(/'/g, "''"))}'!${absRef(s.autoFilter)}</definedName>` : '')).join('');
  return items ? `<definedNames>${items}</definedNames>` : '';
}
const absRef = (r) => r.split(':').map((p) => p.replace(/^([A-Z]+)(\d+)$/, '$$$1$$$2')).join(':');

// ---------- Report builder ----------
// Lays out a branded report sheet: title band, subtitle, key/value blocks, data tables with
// formats and conditional highlights, notes, and charts placed below or beside the tables.
// spec: { name, title, subtitle, width (columns, default from tables), blocks: [
//   { heading, kv: [[label, value, fmt?, style?]] }
//   { heading, columns: [{ header, width?, fmt? }], rows: any[][], rowStyle?: (row, i) => 'good'|'bad'|'warn'|null, highlightCols?, totals?: any[] }
//   { heading, text }   { chart: {...}, height?: rows } ] }
export function reportSheet(spec) {
  const brand = spec.brand === undefined ? ACTIVE_BRAND : spec.brand;
  const blocks = [...(spec.blocks || [])];
  if (brand && (brand.preparedBy || brand.approvedBy || brand.company)) {
    blocks.push({ heading: 'Approval', kv: [['Prepared by', brand.preparedBy || '', 'text'], ['Approved by', brand.approvedBy || '', 'text'], ['Date', '', 'text'], ['Signature', '', 'text']] });
  }
  const tableCols = blocks.filter((b) => b.columns).reduce((m, b) => Math.max(m, b.columns.length), 0);
  const width = Math.max(spec.width || 0, tableCols, 2);
  const rows = [], styles = [], merges = [], rowHeights = {}, charts = [], refs = {};
  const widths = new Array(width).fill(0);
  const fullRow = (value, style) => {
    const r = new Array(width).fill(null); r[0] = value;
    rows.push(r); styles.push(new Array(width).fill(style));
    if (width > 1) merges.push(`A${rows.length}:${colName(width - 1)}${rows.length}`);
  };
  let logoAt = null;
  if (brand) {
    fullRow([brand.company, brand.site].filter(Boolean).join(' · '), S.section); rowHeights[0] = 42;
    if (brand.logo) logoAt = [Math.max(1, width - 2), 0];
  }
  fullRow(spec.title, S.title); rowHeights[rows.length - 1] = 30;
  const made = new Date().toISOString().slice(0, 10);
  fullRow(brand
    ? [brand.docNo && `Document ${brand.docNo}`, brand.rev && `Rev ${brand.rev}`, `Date ${made}`, spec.subtitle].filter(Boolean).join(' · ')
    : spec.subtitle || `Created ${made} with QMS Tools by Flow360 (qmstools.flow360.tech)`, S.subtitle);
  const blank = () => { rows.push([]); styles.push([]); };
  let firstTableHeader = null;
  for (const b of blocks) {
    blank();
    if (b.heading) { rows.push([b.heading]); styles.push([S.section]); rowHeights[rows.length - 1] = 20; }
    if (b.kv) {
      for (const [label, value, fmt, style, key] of b.kv) {
        if (key) refs[key] = `$B$${rows.length + 1}`;
        const r = new Array(width).fill(null); r[0] = label; r[1] = value;
        const st = new Array(width).fill(null); st[0] = S.label; st[1] = style ?? FORMAT[fmt || 'wrap'] ?? S.wrap;
        for (let c = 2; c < width; c++) st[c] = st[1];
        rows.push(r); styles.push(st);
        if (width > 2) merges.push(`B${rows.length}:${colName(width - 1)}${rows.length}`);
      }
      widths[0] = Math.max(widths[0], 30);
    }
    if (b.columns) {
      if (firstTableHeader === null) firstTableHeader = rows.length;
      if (b.key) refs[b.key] = rows.length + 2; // 1-based row number of the first data row
      rows.push(b.columns.map((c) => c.header)); styles.push(b.columns.map(() => S.header));
      b.columns.forEach((c, i) => { widths[i] = Math.max(widths[i], c.width || Math.min(48, Math.max(10, String(c.header).length + 4))); });
      if (!b.rows.length) { rows.push(['(none)']); styles.push([S.note]); }
      b.rows.forEach((r, ri) => {
        const hl = b.rowStyle ? b.rowStyle(r, ri) : null;
        rows.push(r);
        styles.push(b.columns.map((c, ci) => (hl && (!b.highlightCols || b.highlightCols.includes(ci)) ? toneStyle(hl, c.fmt || 'text') : FORMAT[c.fmt || 'text'] ?? S.text)));
        b.columns.forEach((c, ci) => { if (!c.width && (c.fmt || 'text') === 'text') widths[ci] = Math.max(widths[ci], Math.min(48, cellText(r[ci]).length + 2)); });
      });
      if (b.totals) { rows.push(b.totals); styles.push(b.columns.map((c) => (c.fmt && c.fmt !== 'text' ? FORMAT[c.fmt] : S.total))); styles[styles.length - 1] = styles[styles.length - 1].map((s) => (s === S.text ? S.total : s)); }
    }
    if (b.text) { fullRow(b.text, S.note); rowHeights[rows.length - 1] = Math.min(120, 15 * Math.ceil(String(b.text).length / (width * 14))); }
    if (b.chart) {
      const h = b.height || 18;
      charts.push({ ...b.chart, from: [0, rows.length], to: [Math.max(width, 6), rows.length + h] });
      for (let i = 0; i < h; i++) blank();
    }
  }
  rows.push([]); styles.push([]);
  rows.push(['Results are for information. Check important figures against your own procedures.']); styles.push([S.note]);
  return { name: spec.name, rows, styles, merges, rowHeights, charts, refs, logoAt, widths: widths.map((w) => w || 14), landscape: spec.landscape ?? width > 6, freezeRows: 0 };
}

// Builds a report whose formulas refer to its own cells: build(refs) is called once to learn where
// keyed kv rows (and keyed tables) land, then again with those addresses.
export function reportSheetWithRefs(build) {
  const first = reportSheet(build(new Proxy({}, { get: () => '$B$1' })));
  return reportSheet(build(first.refs));
}

// A plain data sheet: one header row, formats per column, frozen header and filter.
export function dataSheet({ name, columns, rows }) {
  const styles = [columns.map(() => S.header), ...rows.map(() => columns.map((c) => FORMAT[c.fmt || 'text'] ?? S.text))];
  const widths = columns.map((c, i) => c.width || Math.min(48, Math.max(String(c.header).length + 4, ...rows.slice(0, 300).map((r) => cellText(r[i]).length + 2), 8)));
  const last = colName(Math.max(0, columns.length - 1)) + (rows.length + 1);
  return { name, rows: [columns.map((c) => c.header), ...rows], styles, widths, freezeRows: 1, autoFilter: `A1:${last}`, landscape: columns.length > 6 };
}

function cellText(v) { return v && typeof v === 'object' ? String(v.v ?? '') : String(v ?? ''); }

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
