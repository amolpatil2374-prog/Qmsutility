// ISO 9001 document drafts: text markup, HTML view, Word (.docx) and Excel export.
// Runs in the browser (downloads) and in Node (build-time pages, tests). No library, no upload.
//
// Body markup, one string per line:
//   "## Heading"        numbered sub-heading (x.y)
//   "- item"            bullet list         "1. item"  numbered list
//   "| a | b |"         table row (first row of a run is the header)
//   "> text"            note box            ""  ends a table (two tables in a row)
//   anything else: paragraph
// Inline: **bold**, [fill in] (highlighted text the user replaces), {company} (company name).
import { zipStore, xmlEscape, writeXlsx, reportSheet } from './xlsx.js';

export const DOC_KINDS = { manual: 'Quality manual', policy: 'Policy', procedure: 'Procedure', register: 'Register', form: 'Form' };

// ---------- context (company details typed by the user) ----------
export const DEFAULT_CTX = { company: '', preparedBy: '', reviewedBy: '', approvedBy: '', effective: '', rev: '00' };
export function cleanCtx(c = {}) {
  const s = (v, n = 80) => (v === null || v === undefined ? '' : String(v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n));
  const eff = s(c.effective, 10);
  return { company: s(c.company), preparedBy: s(c.preparedBy, 60), reviewedBy: s(c.reviewedBy, 60), approvedBy: s(c.approvedBy, 60),
    effective: /^\d{4}-\d{2}-\d{2}$/.test(eff) ? eff : '', rev: s(c.rev, 8) || '00' };
}
const companyOf = (ctx) => ctx.company || '[Company Name]';
export const fillText = (text, ctx) => String(text).replace(/\{company\}/g, companyOf(ctx));

// ---------- markup parser ----------
export function parseBody(lines) {
  const out = [];
  for (const raw of lines || []) {
    const line = String(raw);
    const last = out[out.length - 1];
    let m;
    if ((m = line.match(/^## (.*)$/))) out.push({ t: 'h', text: m[1] });
    else if ((m = line.match(/^- (.*)$/))) { if (last?.t === 'ul') last.items.push(m[1]); else out.push({ t: 'ul', items: [m[1]] }); }
    else if ((m = line.match(/^\d+\. (.*)$/))) { if (last?.t === 'ol') last.items.push(m[1]); else out.push({ t: 'ol', items: [m[1]] }); }
    else if (/^\|.*\|$/.test(line)) {
      const cells = line.slice(1, -1).split('|').map((c) => c.trim());
      if (last?.t === 'table' && last.rows[0].length === cells.length) last.rows.push(cells); else out.push({ t: 'table', rows: [cells] });
    } else if (line === '') out.push({ t: 'sep' });
    else if ((m = line.match(/^> (.*)$/))) out.push({ t: 'note', text: m[1] });
    else out.push({ t: 'p', text: line });
  }
  return out.filter((b) => b.t !== 'sep');
}

/** Split inline text into runs: { text, bold?, fill? } */
export function inlineRuns(text, ctx) {
  const runs = [];
  const re = /\*\*(.+?)\*\*|\[([^\]]+)\]|\{company\}/g;
  const src = String(text);
  let i = 0, m;
  while ((m = re.exec(src))) {
    if (m.index > i) runs.push({ text: src.slice(i, m.index) });
    if (m[1] !== undefined) runs.push({ text: fillText(m[1], ctx), bold: true });
    else if (m[2] !== undefined) runs.push({ text: m[2], fill: true });
    else runs.push(ctx.company ? { text: ctx.company } : { text: 'Company Name', fill: true });
    i = re.lastIndex;
  }
  if (i < src.length) runs.push({ text: src.slice(i) });
  return runs;
}
export const plainText = (text, ctx) => inlineRuns(text, ctx).map((r) => (r.fill ? `[${r.text}]` : r.text)).join('');

// ---------- document model ----------
export function docMeta(doc, ctx) {
  return [
    ['Document no.', doc.id], ['Revision', ctx.rev || '00'], ['Effective date', ctx.effective || '[dd-mm-yyyy]'],
    ['Prepared by', ctx.preparedBy || '[Name, role]'], ['Reviewed by', ctx.reviewedBy || '[Name, role]'], ['Approved by', ctx.approvedBy || '[Name, role]'],
  ];
}
export function revisionRows(doc, ctx) {
  return [['Rev', 'Date', 'Description of change', 'Approved by'], [ctx.rev || '00', ctx.effective || '[dd-mm-yyyy]', 'First issue', ctx.approvedBy || '[Name]']];
}
/** Sections with their computed numbers: [{ no, h, blocks }] */
export function numberedSections(doc) {
  return doc.sections.map((s, i) => {
    let sub = 0;
    const blocks = parseBody(s.body).map((b) => (b.t === 'h' ? { ...b, no: `${i + 1}.${++sub}` } : b));
    return { no: String(i + 1), h: s.h, blocks };
  });
}

// ---------- HTML ----------
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const htmlInline = (text, ctx) => inlineRuns(text, ctx).map((r) => (r.fill ? `<span class="fill">${esc(r.text)}</span>` : r.bold ? `<strong>${esc(r.text)}</strong>` : esc(r.text))).join('');
function htmlBlocks(blocks, ctx) {
  return blocks.map((b) => {
    if (b.t === 'h') return `<h3>${b.no} ${esc(b.text)}</h3>`;
    if (b.t === 'ul') return `<ul>${b.items.map((x) => `<li>${htmlInline(x, ctx)}</li>`).join('')}</ul>`;
    if (b.t === 'ol') return `<ol>${b.items.map((x) => `<li>${htmlInline(x, ctx)}</li>`).join('')}</ol>`;
    if (b.t === 'note') return `<p class="doc-note">${htmlInline(b.text, ctx)}</p>`;
    if (b.t === 'table') {
      const [head, ...rows] = b.rows;
      const wts = colWeights(b.rows), tot = wts.reduce((a, x) => a + x, 0);
      const cols = `<colgroup>${wts.map((x) => `<col style="width:${((100 * x) / tot).toFixed(1)}%">`).join('')}</colgroup>`;
      return `<div class="doc-table-wrap"><table class="doc-table${head.length > 4 ? ' many' : ''}">${cols}<thead><tr>${head.map((c) => `<th>${htmlInline(c, ctx)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${head.map((_, i) => `<td>${htmlInline(r[i] ?? '', ctx)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    }
    return `<p>${htmlInline(b.text, ctx)}</p>`;
  }).join('\n');
}
/** The document as an HTML "paper" page (used at build time and live in the viewer). */
export function docHtml(doc, ctx = DEFAULT_CTX) {
  ctx = cleanCtx(ctx);
  const meta = docMeta(doc, ctx);
  const cell = (k, v) => `<td><span class="dc-l">${esc(k)}</span>${htmlInline(v, ctx)}</td>`;
  const head = `<table class="doc-control"><tbody>
<tr><td rowspan="2" class="dc-company">${htmlInline('{company}', ctx)}</td><td colspan="2" class="dc-title"><span class="dc-l">${esc(DOC_KINDS[doc.kind])}</span>${esc(doc.title)}</td>${cell(meta[0][0], meta[0][1])}</tr>
<tr>${cell(meta[1][0], meta[1][1])}${cell(meta[2][0], meta[2][1])}<td><span class="dc-l">Status</span>${ctx.approvedBy && ctx.effective ? "Issued" : "Draft"}</td></tr>
<tr>${cell(meta[3][0], meta[3][1])}${cell(meta[4][0], meta[4][1])}<td colspan="2"><span class="dc-l">${esc(meta[5][0])}</span>${htmlInline(meta[5][1], ctx)}</td></tr>
</tbody></table>`;
  const body = numberedSections(doc).map((s) => `<section class="doc-sec"><h2>${s.no}. ${htmlInline(s.h, ctx)}</h2>\n${htmlBlocks(s.blocks, ctx)}</section>`).join('\n');
  const rev = revisionRows(doc, ctx);
  const revHtml = `<section class="doc-sec doc-rev"><h2>Revision history</h2><table class="doc-table"><thead><tr>${rev[0].map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rev.slice(1).map((r) => `<tr>${r.map((c) => `<td>${htmlInline(c, ctx)}</td>`).join('')}</tr>`).join('')}</tbody></table></section>`;
  return `${head}\n${body}\n${revHtml}\n<p class="doc-foot">${esc(doc.id)} rev ${esc(ctx.rev)} · ${htmlInline('{company}', ctx)} · Printed copies are uncontrolled unless stamped "Controlled copy".</p>`;
}

// ---------- Word (.docx, WordprocessingML) ----------
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NAVY = '12103A', ACCENT = '4F46E5', SOFT = 'EEEDFF', LINE = 'B9B8CC', MUTED = '6B6A85', FILL = 'FFF2B3';
const xt = (s) => `<w:t xml:space="preserve">${xmlEscape(s)}</w:t>`;
function wRuns(text, ctx, base = {}) {
  return inlineRuns(text, ctx).map((r) => {
    const pr = [(r.bold || base.bold) && '<w:b/>', base.color && `<w:color w:val="${base.color}"/>`, base.sz && `<w:sz w:val="${base.sz}"/><w:szCs w:val="${base.sz}"/>`,
      r.fill && `<w:shd w:val="clear" w:color="auto" w:fill="${FILL}"/>`].filter(Boolean).join('');
    return `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}${xt(r.fill ? `[${r.text}]` : r.text)}</w:r>`;
  }).join('');
}
const wP = (inner, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${inner}</w:p>`;
const border = (sz = 4, color = LINE) => ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="${sz}" w:space="0" w:color="${color}"/>`).join('');
function wCell(content, { w, shade, span, vMerge, bold, color, sz } = {}, ctx) {
  const tcPr = [`<w:tcW w:w="${w}" w:type="dxa"/>`, span && `<w:gridSpan w:val="${span}"/>`, vMerge && `<w:vMerge${vMerge === 'restart' ? ' w:val="restart"' : ''}/>`,
    shade && `<w:shd w:val="clear" w:color="auto" w:fill="${shade}"/>`, '<w:vAlign w:val="center"/>'].filter(Boolean).join('');
  const paras = Array.isArray(content) ? content : [content];
  return `<w:tc><w:tcPr>${tcPr}</w:tcPr>${paras.map((p) => (p && p.startsWith('<w:p') ? p : wP(wRuns(p ?? '', ctx, { bold, color, sz }), '<w:spacing w:before="40" w:after="40"/>'))).join('')}</w:tc>`;
}
const wTable = (grid, rows, { widthPct = 5000 } = {}) => `<w:tbl><w:tblPr><w:tblW w:w="${widthPct}" w:type="pct"/><w:tblBorders>${border()}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="90" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${grid.map((g) => `<w:gridCol w:w="${g}"/>`).join('')}</w:tblGrid>${rows.join('')}</w:tbl>`;
// tall: a row to be filled in by hand gets room to write.
const wRow = (cells, header = false, tall = false) => `<w:tr>${header ? '<w:trPr><w:tblHeader/></w:trPr>' : tall ? '<w:trPr><w:trHeight w:val="440"/></w:trPr>' : ''}${cells.join('')}</w:tr>`;
/** Relative column widths: longest text in the column (capped); columns left blank for writing get room. */
export function colWeights(rows) {
  return rows[0].map((h, i) => {
    const body = rows.slice(1).map((r) => String(r[i] ?? '').trim());
    const all = [String(h), ...body];
    const longest = Math.max(...all.map((x) => x.length));
    const word = Math.max(...all.flatMap((x) => x.split(/\s+/)).map((w) => w.length));
    return Math.max(7, word + 2, Math.min(36, body.every((x) => !x) && String(h).length >= 5 ? Math.max(longest, 22) : longest));
  });
}
const small = (label, value, ctx) => wP(`<w:r><w:rPr><w:color w:val="${MUTED}"/><w:sz w:val="14"/></w:rPr>${xt(label)}</w:r><w:r><w:br/></w:r>${wRuns(value, ctx, { sz: 18, bold: true })}`, '<w:spacing w:before="20" w:after="20"/>');
const field = (instr) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;

function docxHeader(doc, ctx, logo) {
  const meta = docMeta(doc, ctx);
  const q = Math.floor(textWidth(doc) / 4);
  const g = [q, q, q, q];
  const company = logo
    ? wP(`<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${logo.cx}" cy="${logo.cy}"/><wp:docPr id="1" name="Logo"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="logo.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${logo.cx}" cy="${logo.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`, '<w:jc w:val="center"/>')
      + wP(wRuns('{company}', ctx, { bold: true, sz: 18, color: NAVY }), '<w:jc w:val="center"/>')
    : wP(wRuns('{company}', ctx, { bold: true, sz: 24, color: NAVY }), '<w:jc w:val="center"/>');
  const title = wP(`<w:r><w:rPr><w:color w:val="${MUTED}"/><w:sz w:val="14"/></w:rPr>${xt(DOC_KINDS[doc.kind].toUpperCase())}</w:r><w:r><w:br/></w:r><w:r><w:rPr><w:b/><w:color w:val="${NAVY}"/><w:sz w:val="26"/></w:rPr>${xt(doc.title)}</w:r>`, '<w:spacing w:before="40" w:after="40"/>');
  const page = wP(`<w:r><w:rPr><w:color w:val="${MUTED}"/><w:sz w:val="14"/></w:rPr>${xt('Page')}</w:r><w:r><w:br/></w:r><w:r><w:rPr><w:b/><w:sz w:val="18"/></w:rPr></w:r>${field('PAGE').replace(/<w:r>/g, '<w:r><w:rPr><w:b/><w:sz w:val="18"/></w:rPr>')}<w:r><w:rPr><w:b/><w:sz w:val="18"/></w:rPr>${xt(' of ')}</w:r>${field('NUMPAGES').replace(/<w:r>/g, '<w:r><w:rPr><w:b/><w:sz w:val="18"/></w:rPr>')}`, '<w:spacing w:before="20" w:after="20"/>');
  const rows = [
    wRow([wCell([company], { w: g[0], vMerge: 'restart' }, ctx), wCell([title], { w: g[1] + g[2], span: 2, shade: SOFT }, ctx), wCell([small(meta[0][0], meta[0][1], ctx)], { w: g[3] }, ctx)]),
    wRow([wCell([wP('')], { w: g[0], vMerge: 'continue' }, ctx), wCell([small(meta[1][0], meta[1][1], ctx)], { w: g[1] }, ctx), wCell([small(meta[2][0], meta[2][1], ctx)], { w: g[2] }, ctx), wCell([page], { w: g[3] }, ctx)]),
    wRow([wCell([small(meta[3][0], meta[3][1], ctx)], { w: g[0] }, ctx), wCell([small(meta[4][0], meta[4][1], ctx)], { w: g[1] }, ctx), wCell([small(meta[5][0], meta[5][1], ctx)], { w: g[2] + g[3], span: 2 }, ctx)]),
  ];
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:hdr xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">${wTable(g, rows)}${wP('', '<w:spacing w:after="0"/>')}</w:hdr>`;
}
function docxFooter(doc, ctx) {
  const left = `${doc.id} rev ${ctx.rev || '00'} · ${plainText('{company}', ctx)}`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr xmlns:w="${W}" xmlns:r="${R}">${wP(`<w:r><w:rPr><w:color w:val="${MUTED}"/><w:sz w:val="15"/></w:rPr>${xt(left)}</w:r><w:r><w:rPr><w:color w:val="${MUTED}"/><w:sz w:val="15"/></w:rPr><w:tab/>${xt('Uncontrolled when printed unless stamped "Controlled copy"')}</w:r>`,
    `<w:pBdr><w:top w:val="single" w:sz="6" w:space="4" w:color="${NAVY}"/></w:pBdr><w:tabs><w:tab w:val="right" w:pos="${textWidth(doc)}"/></w:tabs><w:spacing w:before="0" w:after="0"/>`)}</w:ftr>`;
}

export const isLandscape = (doc) => !!doc.register && doc.register.columns.length > 6;
const textWidth = (doc) => (isLandscape(doc) ? 14570 : 9638); // page width minus 2 cm margins, in twips

function docxBody(doc, ctx) {
  const parts = [];
  let numId = 2; // 1 = bullets; every numbered list gets its own id so it restarts at 1
  const nums = [];
  const TW = textWidth(doc);
  for (const s of numberedSections(doc)) {
    parts.push(wP(wRuns(`${s.no}. ${s.h}`, ctx), '<w:pStyle w:val="Heading1"/>'));
    for (const b of s.blocks) {
      if (b.t === 'h') parts.push(wP(wRuns(`${b.no} ${b.text}`, ctx), '<w:pStyle w:val="Heading2"/>'));
      else if (b.t === 'p') parts.push(wP(wRuns(b.text, ctx)));
      else if (b.t === 'note') parts.push(wP(wRuns(b.text, ctx), `<w:pStyle w:val="Note"/>`));
      else if (b.t === 'ul') for (const it of b.items) parts.push(wP(wRuns(it, ctx), '<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'));
      else if (b.t === 'ol') { const id = numId++; nums.push(id); for (const it of b.items) parts.push(wP(wRuns(it, ctx), `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${id}"/></w:numPr>`)); }
      else if (b.t === 'table') {
        const cols = b.rows[0].length;
        const weights = colWeights(b.rows);
        const total = weights.reduce((a, x) => a + x, 0);
        const grid = weights.map((x) => Math.round((TW * x) / total));
        const rows = b.rows.map((r, ri) => wRow(grid.map((gw, ci) => wCell(r[ci] ?? '', ri === 0 ? { w: gw, shade: NAVY, bold: true, color: 'FFFFFF', sz: 18 } : { w: gw, sz: 18 }, ctx)), ri === 0, ri > 0 && r.slice(1).every((c) => !String(c ?? '').trim())));
        void cols;
        parts.push(wTable(grid, rows), wP('', '<w:spacing w:after="60"/>'));
      }
    }
  }
  // Revision history
  parts.push(wP(xt('Revision history').replace(/^/, '<w:r>').replace(/$/, '</w:r>'), '<w:pStyle w:val="Heading1"/>'));
  const rev = revisionRows(doc, ctx);
  const rg = [1100, 1700, 4438, 2400].map((x) => Math.round((x * textWidth(doc)) / 9638));
  parts.push(wTable(rg, rev.map((r, ri) => wRow(rg.map((gw, ci) => wCell(r[ci], ri === 0 ? { w: gw, shade: NAVY, bold: true, color: 'FFFFFF', sz: 18 } : { w: gw, sz: 18 }, ctx)), ri === 0))));
  return { xml: parts.join(''), nums };
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:color w:val="252438"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="${ACCENT}"/></w:pBdr><w:spacing w:before="280" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="${NAVY}"/><w:sz w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="180" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:color w:val="${ACCENT}"/><w:sz w:val="22"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60"/><w:ind w:left="567" w:hanging="283"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Note"><w:name w:val="Note"/><w:basedOn w:val="Normal"/><w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="${ACCENT}"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="${SOFT}"/><w:ind w:left="200"/></w:pPr><w:rPr><w:sz w:val="19"/></w:rPr></w:style>
<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
</w:styles>`;

function numberingXml(nums) {
  const bullet = `<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="567" w:hanging="283"/></w:pPr><w:rPr><w:color w:val="${ACCENT}"/></w:rPr></w:lvl></w:abstractNum>`;
  const decimal = `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="567" w:hanging="340"/></w:pPr></w:lvl></w:abstractNum>`;
  const numEls = `<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>` + nums.map((id) => `<w:num w:numId="${id}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:numbering xmlns:w="${W}">${bullet}${decimal}${numEls}</w:numbering>`;
}

/** Build a .docx. logo: { png: Uint8Array, w, h } | null */
export function docxFor(doc, ctxIn = DEFAULT_CTX, logo = null) {
  const ctx = cleanCtx(ctxIn);
  const lg = logo && logo.png ? (() => { const hEmu = 457200; const wEmu = Math.round((hEmu * logo.w) / logo.h); const cx = Math.min(wEmu, 1371600); return { cx, cy: Math.round((cx * logo.h) / logo.w) }; })() : null;
  const { xml, nums } = docxBody(doc, ctx);
  const title = `${doc.id} ${doc.title}`;
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${xml}<w:sectPr><w:headerReference w:type="default" r:id="rIdHdr"/><w:footerReference w:type="default" r:id="rIdFtr"/>${isLandscape(doc) ? '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>' : '<w:pgSz w:w="11906" w:h="16838"/>'}<w:pgMar w:top="2835" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="454" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const rel = (id, type, target) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`;
  const files = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel('rId1', 'officeDocument', 'word/document.xml')}<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
    { name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlEscape(title)}</dc:title><dc:creator>${xmlEscape(ctx.company || 'QMS Tools by Flow360')}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>` },
    { name: 'word/_rels/document.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel('rIdStyles', 'styles', 'styles.xml')}${rel('rIdNum', 'numbering', 'numbering.xml')}${rel('rIdSet', 'settings', 'settings.xml')}${rel('rIdHdr', 'header', 'header1.xml')}${rel('rIdFtr', 'footer', 'footer1.xml')}</Relationships>` },
    { name: 'word/document.xml', data: document },
    { name: 'word/styles.xml', data: STYLES },
    { name: 'word/numbering.xml', data: numberingXml(nums) },
    { name: 'word/settings.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:settings xmlns:w="${W}"><w:updateFields w:val="true"/><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>` },
    { name: 'word/header1.xml', data: docxHeader(doc, ctx, lg) },
    { name: 'word/footer1.xml', data: docxFooter(doc, ctx) },
  ];
  if (lg) {
    files.push({ name: 'word/_rels/header1.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel('rIdLogo', 'image', 'media/logo.png')}</Relationships>` });
    files.push({ name: 'word/media/logo.png', data: logo.png });
  }
  return zipStore(files);
}
export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// ---------- Excel (registers and forms) ----------
/** Workbook for a register (doc.register = { columns: [{ header, width }], rows, blank }). Pro branding comes from xlsx.js setBrand. */
export function xlsxFor(doc, ctxIn = DEFAULT_CTX) {
  const ctx = cleanCtx(ctxIn);
  if (!doc.register) throw new Error(`${doc.id} has no register layout`);
  const { columns, rows = [], blank = 25 } = doc.register;
  const fill = (v) => plainText(v, ctx);
  const data = [...rows.map((r) => columns.map((_, i) => fill(r[i] ?? ''))), ...Array.from({ length: blank }, () => columns.map(() => ''))];
  const meta = docMeta(doc, ctx).map(([k, v]) => [k, fill(v), 'text']);
  const sheet = reportSheet({ name: doc.register.sheet || 'Register', title: `${doc.id} ${doc.title}`, width: columns.length, landscape: true,
    subtitle: `${plainText('{company}', ctx)} · ISO 9001 clause ${doc.clauses.join(', ')}`,
    blocks: [
      { heading: 'Document control', kv: meta },
      ...(doc.register.intro ? [{ text: fill(doc.register.intro) }] : []),
      { heading: doc.register.heading || 'Register', columns: columns.map((c) => ({ header: c.header, width: c.width || 18, fmt: 'wrap' })), rows: data },
      { text: 'Example rows are in the first lines: replace or delete them. Draft from QMS Tools by Flow360 (qmstools.flow360.tech); review it against your own processes before use.' },
    ] });
  return writeXlsx([sheet], { title: `${doc.id} ${doc.title}` });
}

// ---------- library helpers ----------
export const docUrl = (doc) => `/iso-9001-documents/${doc.slug}/`;
export const fileBase = (doc, ctx) => `${doc.id} ${doc.title}${ctx?.rev ? ` rev ${ctx.rev}` : ''}`.replace(/[\\/:*?"<>|]+/g, '-');
