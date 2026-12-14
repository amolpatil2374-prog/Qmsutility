// Browser script for the ISO 9001 document pages and the library hub.
// Personal details stay in this browser (localStorage); downloads are built on the device.
import { DOCS, docById } from './isodocs-data.js';
import { docHtml, docxFor, xlsxFor, cleanCtx, fileBase, DOCX_MIME } from './isodocs.js';
import { XLSX_MIME, zipStore } from './xlsx.js';
import { savedBrand, brandForExport } from './pro.js';
import { ready } from './pro-boot.js';
import { $, download, msg } from './ui.js';

export const CTX_KEY = 'qmstools.isodocs.v1';
const store = () => { try { return localStorage; } catch { return null; } };
function loadCtx() {
  let c = null;
  try { c = JSON.parse(store()?.getItem(CTX_KEY) || 'null'); } catch { c = null; }
  if (c) return cleanCtx(c);
  const b = savedBrand();
  return cleanCtx(b ? { company: b.company, preparedBy: b.preparedBy, approvedBy: b.approvedBy, rev: b.rev } : {});
}
const saveCtx = (c) => { try { store()?.setItem(CTX_KEY, JSON.stringify(c)); } catch { /* private mode: keep in memory */ } };

const docId = document.querySelector('[data-isodoc]')?.dataset.isodoc;
const doc = docId ? docById(docId) : null;
const out = $('msg');
let ctx = loadCtx();

const inputs = [...document.querySelectorAll('[data-p]')];
for (const i of inputs) i.value = ctx[i.dataset.p] && !(i.dataset.p === 'rev' && ctx.rev === '00') ? ctx[i.dataset.p] : '';
function render() { if (doc) $('paper').innerHTML = docHtml(doc, ctx); }
if (doc && (ctx.company || ctx.preparedBy || ctx.approvedBy || ctx.effective || ctx.reviewedBy || ctx.rev !== '00')) render();
for (const i of inputs) i.addEventListener('input', () => {
  ctx = cleanCtx(Object.fromEntries(inputs.map((x) => [x.dataset.p, x.value])));
  saveCtx(ctx);
  render();
});
if (!ctx.company) $('personal')?.setAttribute('open', '');

async function proLogo() {
  const status = await ready;
  if (!status.active) return { ok: false };
  const b = brandForExport(savedBrand());
  return { ok: true, logo: b?.logo || null };
}
async function guard() {
  const p = await proLogo();
  if (!p.ok) msg(out, 'Downloads are part of QMS Tools Pro. Reading every document stays free.', 'warn');
  return p;
}
const name = (d, ext) => `${fileBase(d, ctx)}.${ext}`;

$('dl-docx')?.addEventListener('click', async () => {
  const p = await guard(); if (!p.ok) return;
  download(docxFor(doc, ctx, p.logo), name(doc, 'docx'), DOCX_MIME);
  msg(out, `Downloaded ${name(doc, 'docx')}. Highlighted fields still need your input.`);
});
$('dl-xlsx')?.addEventListener('click', async () => {
  const p = await guard(); if (!p.ok) return;
  download(xlsxFor(doc, ctx), name(doc, 'xlsx'), XLSX_MIME);
  msg(out, `Downloaded ${name(doc, 'xlsx')}.`);
});
$('dl-pdf')?.addEventListener('click', async () => {
  const p = await guard(); if (!p.ok) return;
  msg(out, 'Choose "Save as PDF" as the printer to keep a PDF copy.');
  window.print();
});
$('dl-all')?.addEventListener('click', async () => {
  const p = await guard(); if (!p.ok) return;
  const files = [];
  for (const d of DOCS) {
    const folder = d.group.replace(/[^A-Za-z0-9 ]+/g, '').trim();
    files.push({ name: `ISO 9001 documents/${folder}/${name(d, 'docx')}`, data: docxFor(d, ctx, p.logo) });
    if (d.register) files.push({ name: `ISO 9001 documents/${folder}/${name(d, 'xlsx')}`, data: xlsxFor(d, ctx) });
  }
  download(zipStore(files), `ISO 9001 documents${ctx.company ? ` - ${ctx.company.replace(/[\\/:*?"<>|]+/g, '-')}` : ''}.zip`, 'application/zip');
  msg(out, `Downloaded ${files.length} files. Unzip the folder, then edit each document in Word or Excel.`);
});

ready.then((s) => {
  const line = $('pro-line');
  if (!line) return;
  if (s.active && s.via === 'launch') line.innerHTML = '<span class="pro-badge">Pro</span> Downloads are free during launch. <a href="/pro/">Add your logo</a> to put it in every document header.';
  else if (s.active) line.innerHTML = `<span class="pro-badge">Pro</span> Active until ${s.exp}. <a href="/pro/">Branding settings</a>.`;
});
