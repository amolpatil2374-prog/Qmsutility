import test from 'node:test';
import assert from 'node:assert/strict';
import { DOCS, GROUPS, docById } from '../src/lib/isodocs-data.js';
import { CLAUSES } from '../src/lib/isodocs-clauses.js';
import { parseBody, inlineRuns, docHtml, docxFor, xlsxFor, cleanCtx, colWeights, plainText, numberedSections } from '../src/lib/isodocs.js';
import { unzip, readXlsx } from '../src/lib/xlsx.js';
import { referencedIds, pageTitle } from '../scripts/isodocs-pages.mjs';

const CTX = { company: 'Acme & Sons <Pvt> Ltd', preparedBy: 'A. Rao, QM', approvedBy: 'R. Sharma, MD', effective: '2026-12-09', rev: '01' };

// Minimal well-formedness check: every opened tag is closed in order.
function wellFormed(xml) {
  const stack = [];
  for (const m of xml.replace(/<\?xml[^>]*\?>/, '').matchAll(/<(\/?)([A-Za-z_][\w:.-]*)[^>]*?(\/?)>/g)) {
    const [, close, name, self] = m;
    if (self) continue;
    if (close) { const open = stack.pop(); if (open !== name) return `</${name}> closes <${open}>`; } else stack.push(name);
  }
  return stack.length ? `unclosed <${stack.pop()}>` : null;
}

test('library: unique ids and slugs, known groups, SEO limits', () => {
  assert.ok(DOCS.length >= 30);
  assert.equal(new Set(DOCS.map((d) => d.id)).size, DOCS.length);
  assert.equal(new Set(DOCS.map((d) => d.slug)).size, DOCS.length);
  for (const d of DOCS) {
    assert.ok(GROUPS.includes(d.group), `${d.id} group`);
    assert.match(d.slug, /^[a-z0-9-]+$/);
    assert.ok(d.summary.length <= 155, `${d.id} summary length`);
    assert.ok(pageTitle(d).length <= 60, `${d.id} title length`);
    assert.ok(d.sections.length >= 2, `${d.id} sections`);
  }
});

test('every document maps to real clauses, and every clause is covered', () => {
  const nos = CLAUSES.map((c) => c[0]);
  for (const d of DOCS) for (const c of d.clauses) assert.ok(nos.some((n) => c === n || c.startsWith(n + '.')), `${d.id}: unknown clause ${c}`);
  for (const [no] of CLAUSES) assert.ok(DOCS.some((d) => d.clauses.some((c) => c === no || c.startsWith(no + '.'))), `clause ${no} not covered`);
  assert.ok(docById('QSP-15').clauses.includes('9.2'));
  assert.ok(docById('QSP-16').clauses.includes('9.3'));
  assert.ok(docById('QSP-04').clauses.includes('7.5'));
});

test('every QM/QP/QSP/QF reference points to a document in the library', () => {
  for (const d of DOCS) {
    const all = [...new Set(JSON.stringify(d.sections).match(/\b(?:QM|QP|QSP|QF)-\d{2}\b/g) || [])].filter((x) => x !== d.id);
    assert.deepEqual(all.filter((x) => !docById(x)), [], `${d.id} refers to missing documents`);
    assert.equal(referencedIds(d).length, all.length);
  }
});

test('markup parser: lists, tables, notes, sub-headings and table separators', () => {
  const b = parseBody(['## Sub', 'Para **bold**', '- a', '- b', '1. one', '2. two', '| H1 | H2 |', '| x | y |', '', '| P | Q |', '| 1 | 2 |', '> note']);
  assert.deepEqual(b.map((x) => x.t), ['h', 'p', 'ul', 'ol', 'table', 'table', 'note']);
  assert.deepEqual(b[2].items, ['a', 'b']);
  assert.deepEqual(b[4].rows, [['H1', 'H2'], ['x', 'y']]);
  // A table with a different column count starts a new table even without a blank line.
  assert.equal(parseBody(['| a | b |', '| c | d |', '| x | y | z |']).length, 2);
  const s = numberedSections({ sections: [{ h: 'One', body: ['## A', 'x', '## B'] }, { h: 'Two', body: ['## C'] }] });
  assert.deepEqual(s.flatMap((x) => x.blocks.filter((b) => b.t === 'h').map((b) => b.no)), ['1.1', '1.2', '2.1']);
});

test('inline runs: bold, fill-in fields and company name', () => {
  assert.deepEqual(inlineRuns('A **b** [c] {company}', { company: 'X' }), [{ text: 'A ' }, { text: 'b', bold: true }, { text: ' ' }, { text: 'c', fill: true }, { text: ' ' }, { text: 'X' }]);
  assert.equal(plainText('{company} [x]', { company: '' }), '[Company Name] [x]');
});

test('context is cleaned', () => {
  const c = cleanCtx({ company: '  A\u0007B ', effective: '09-12-2026', rev: '' });
  assert.equal(c.company, 'A B');
  assert.equal(c.effective, '');
  assert.equal(c.rev, '00');
});

test('HTML view: header, company filled and escaped, no raw markup left', () => {
  for (const d of DOCS) {
    const h = docHtml(d, CTX);
    assert.ok(h.includes(d.id) && h.includes('Revision history'));
    assert.ok(!h.includes('{company}'), `${d.id} has an unreplaced {company}`);
    assert.ok(!/\*\*|^\| |<script/m.test(h), `${d.id} raw markup`);
    assert.ok(h.includes('Acme &amp; Sons &lt;Pvt&gt; Ltd'));
  }
  assert.ok(docHtml(docById('QM-01'), {}).includes('<span class="fill">Company Name</span>'));
});

test('Word files: valid package, well-formed XML, company and revision in header', async () => {
  for (const d of DOCS) {
    const z = await unzip(docxFor(d, CTX));
    const names = z.names;
    for (const n of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/numbering.xml', 'word/header1.xml', 'word/footer1.xml']) assert.ok(names.includes(n), `${d.id} missing ${n}`);
    for (const n of names.filter((x) => x.endsWith('.xml') || x.endsWith('.rels'))) {
      const err = wellFormed(await z.text(n));
      assert.equal(err, null, `${d.id} ${n}: ${err}`);
    }
    const doc = await z.text('word/document.xml');
    const hdr = await z.text('word/header1.xml');
    assert.ok(hdr.includes('Acme &amp; Sons &lt;Pvt&gt; Ltd') && hdr.includes(d.id) && hdr.includes('>01<'), `${d.id} header`);
    assert.ok(!doc.includes('{company}'));
    // Every numbered list id used in the body is defined in numbering.xml.
    const num = await z.text('word/numbering.xml');
    for (const [, id] of doc.matchAll(/<w:numId w:val="(\d+)"\/>/g)) assert.ok(num.includes(`w:numId="${id}"`), `${d.id} numId ${id}`);
  }
});

test('Word file embeds a logo when one is given', async () => {
  const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const z = await unzip(docxFor(docById('QP-01'), CTX, { png, w: 200, h: 100 }));
  assert.ok(z.names.includes('word/media/logo.png'));
  assert.ok((await z.text('word/header1.xml')).includes('r:embed="rIdLogo"'));
});

test('Excel registers: header row and example rows are written as values', async () => {
  for (const d of DOCS.filter((x) => x.register)) {
    const { sheets } = await readXlsx(xlsxFor(d, CTX));
    const rows = sheets[0].rows;
    const head = rows.findIndex((r) => r[0] === d.register.columns[0].header && r[1] === d.register.columns[1].header);
    assert.ok(head > 0, `${d.id} header row`);
    assert.equal(rows[head + 1][0], plainText(d.register.rows[0][0], CTX));
    assert.ok(rows.some((r) => r.some((c) => String(c ?? '').includes('Acme & Sons'))), `${d.id} company name`);
  }
});

test('column widths: write-in columns get room, short headers do not', () => {
  const w = colWeights([['Field', 'Entry'], ['Batch / lot no.', ''], ['Quantity', '']]);
  assert.ok(w[1] >= 22);
  const m = colWeights([['Jan', 'Feb'], ['', ''], ['P', '']]);
  assert.ok(m[0] < 10 && m[1] < 10);
});
