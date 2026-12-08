import test from 'node:test';
import assert from 'node:assert/strict';
import { writeXlsx, reportSheet, unzip, readXlsx, setBrand, getBrand } from '../src/lib/xlsx.js';

// 1×1 transparent PNG.
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));
const BRAND = { company: 'Acme Castings & Co', site: 'Pune plant', docNo: 'QF-07', rev: 'B', preparedBy: 'R. Shah', approvedBy: '', logo: { png: PNG, w: 300, h: 100 } };
const spec = () => ({ name: 'Report', title: 'Gauge study', blocks: [{ heading: 'Result', kv: [['%GRR', 0.12, 'pct']] }] });

test('without branding the standard footer and subtitle are kept', async () => {
  setBrand(null);
  const z = await unzip(writeXlsx([reportSheet(spec())]));
  assert.match(await z.text('xl/worksheets/sheet1.xml'), /QMS Tools by Flow360/);
  assert.equal(z.names.some((f) => f.startsWith('xl/media/')), false);
});

test('branded report: company row, document number, approval block, logo and footer', async () => {
  setBrand(BRAND);
  assert.equal(getBrand().company, 'Acme Castings & Co');
  const bytes = writeXlsx([reportSheet(spec())], { title: 'Gauge study' });
  setBrand(null);
  const z = await unzip(bytes);
  const sheet = await z.text('xl/worksheets/sheet1.xml');
  assert.doesNotMatch(sheet, /QMS Tools by Flow360/);
  assert.match(sheet, /Acme Castings &amp;&amp; Co · QF-07 rev B/, 'ampersand doubled for the Excel footer code');
  assert.match(sheet, /<drawing r:id="rId1"\/>/);
  assert.ok(z.names.includes('xl/media/image1.png'));
  const drawing = await z.text('xl/drawings/drawing1.xml');
  assert.match(drawing, /<xdr:pic>/); assert.match(drawing, /r:embed="rId1"/);
  assert.match(await z.text('xl/drawings/_rels/drawing1.xml.rels'), /media\/image1\.png/);
  assert.match(await z.text('[Content_Types].xml'), /Extension="png"/);
  const wb = await readXlsx(bytes);
  const cells = wb.sheets[0].rows.flat().filter((v) => v !== null && v !== '');
  assert.equal(cells[0], 'Acme Castings & Co · Pune plant');
  assert.equal(cells[1], 'Gauge study');
  assert.match(cells[2], /^Document QF-07 · Rev B · Date \d{4}-\d{2}-\d{2}$/);
  for (const label of ['Approval', 'Prepared by', 'R. Shah', 'Approved by', 'Signature']) assert.ok(cells.includes(label), label);
});
