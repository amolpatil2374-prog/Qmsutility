// Build-time pages for the ISO 9001 document drafts library: one hub and one page per document.
// The text comes from src/lib/isodocs-data*.js, the same source the browser uses for Word and
// Excel downloads, so the page and the download cannot drift apart.
import { DOCS, GROUPS, docById } from '../src/lib/isodocs-data.js';
import { CLAUSES, clauseTitle } from '../src/lib/isodocs-clauses.js';
import { docHtml, DOC_KINDS, docUrl, isLandscape } from '../src/lib/isodocs.js';
import { SITE } from '../src/partials.mjs';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fill = (s) => String(s).replace(/\{company\}/g, 'your company');
const HUB = '/iso-9001-documents/';

/** Document ids that a document refers to (for the related-documents list). */
export function referencedIds(doc) {
  const text = JSON.stringify(doc.sections);
  return [...new Set(text.match(/\b(?:QM|QP|QSP|QF)-\d{2}\b/g) || [])].filter((id) => id !== doc.id && docById(id));
}
export const pageTitle = (doc) => `${doc.seoTitle || doc.title} Template (ISO 9001)`;
const kindWord = (doc) => (doc.kind === 'procedure' ? 'procedure' : doc.kind === 'register' ? 'register' : doc.kind === 'form' ? 'form' : doc.kind === 'policy' ? 'policy' : 'manual');

const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;

function toolbar(doc) {
  return `<div class="card isodoc-bar no-print">
  <details class="isodoc-personal" id="personal">
    <summary><strong>Personalise</strong> <span class="muted">company name, approvals, date and revision. Saved in this browser only.</span></summary>
    <div class="isodoc-fields">
      <div class="field"><label for="p-company">Company name</label><input id="p-company" data-p="company" type="text" maxlength="80" autocomplete="organization"></div>
      <div class="field"><label for="p-preparedBy">Prepared by</label><input id="p-preparedBy" data-p="preparedBy" type="text" maxlength="60" placeholder="Name, role"></div>
      <div class="field"><label for="p-reviewedBy">Reviewed by</label><input id="p-reviewedBy" data-p="reviewedBy" type="text" maxlength="60" placeholder="Name, role"></div>
      <div class="field"><label for="p-approvedBy">Approved by</label><input id="p-approvedBy" data-p="approvedBy" type="text" maxlength="60" placeholder="Name, role"></div>
      <div class="field"><label for="p-effective">Effective date</label><input id="p-effective" data-p="effective" type="date"></div>
      <div class="field"><label for="p-rev">Revision</label><input id="p-rev" data-p="rev" type="text" maxlength="8" placeholder="00"></div>
    </div>
  </details>
  <div class="actions">
    <button type="button" class="btn primary" id="dl-docx" data-pro-only><!--ICON:doc-->Download Word</button>
    ${doc.register ? '<button type="button" class="btn" id="dl-xlsx" data-pro-only><!--ICON:table-->Download Excel</button>' : ''}
    <button type="button" class="btn" id="dl-pdf" data-pro-only><!--ICON:print-->Print / save PDF</button>
  </div>
  <p class="isodoc-pro" id="pro-line"><span class="pro-badge">Pro</span> Reading is free. Word${doc.register ? ', Excel' : ''} and PDF downloads with your company name and logo are part of <a href="/pricing/">QMS Tools Pro</a>.</p>
  <div class="alert" id="msg" role="status"></div>
</div>`;
}

function docPage(doc) {
  const title = pageTitle(doc);
  if (title.length > 60) throw new Error(`${doc.id}: title "${title}" is ${title.length} chars; add a shorter seoTitle`);
  const desc = doc.summary;
  if (desc.length > 155) throw new Error(`${doc.id}: summary is ${desc.length} chars (max 155)`);
  const url = SITE + docUrl(doc);
  const related = referencedIds(doc).map(docById);
  const group = DOCS.filter((d) => d.group === doc.group && d.id !== doc.id);
  const kw = kindWord(doc);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:title" content="${esc(`${doc.title}: ISO 9001 ${kw} template`)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta name="theme-color" content="#12103a">
<link rel="stylesheet" href="/assets/site.css">
<style media="print">@page{size:A4${isLandscape(doc) ? ' landscape' : ''};margin:12mm 12mm 14mm}</style>
${ld({ '@context': 'https://schema.org', '@type': 'DigitalDocument', name: `${doc.id} ${doc.title}`, description: desc, url, inLanguage: 'en', isAccessibleForFree: true, about: 'ISO 9001 quality management system', publisher: { '@type': 'Organization', name: 'Flow360', url: 'https://www.flow360.tech/' } })}
</head>
<body>
<!--HEADER-->
<div class="page-head no-print"><div class="container">
  <div class="crumbs"><a href="/">All tools</a> / <a href="${HUB}">ISO 9001 documents</a> / ${esc(doc.id)} · ISO 9001 ${kw}</div>
  <h1>${esc(doc.title)} template</h1>
  <p class="lead">${esc(desc)}</p>
</div></div>

<main class="container" data-isodoc="${esc(doc.id)}">
${toolbar(doc)}
<article class="doc-paper${isLandscape(doc) ? ' wide' : ''}" id="paper" aria-label="${esc(doc.id)} ${esc(doc.title)}">
${docHtml(doc)}
</article>

<section class="block guide no-print">
  <div class="prose">
    <h2>What this ${kw} covers</h2>
    <p>${esc(doc.id)} ${esc(doc.title)} supports these parts of ISO 9001. The descriptions are our summary, not the wording of the standard.</p>
    <table class="data compact"><thead><tr><th>Clause</th><th>What it is about</th></tr></thead><tbody>
${doc.clauses.map((c) => `<tr><td>${esc(c)}</td><td>${esc(clauseTitle(c) || clauseTitle(c.split('.').slice(0, 2).join('.')))}</td></tr>`).join('\n')}
    </tbody></table>
    <h2>How to adapt it</h2>
    <ol class="steps">
      <li><strong>Personalise the header.</strong> Type your company name, approvers, date and revision above. They are filled in on the page and in every download.</li>
      <li><strong>Replace every highlighted <span class="fill">[field]</span></strong> with your own facts: roles, locations, time limits, systems. Delete what does not apply rather than keeping text you do not do.</li>
      <li><strong>Check it against how you really work.</strong> An auditor compares the document with practice. Change the document or the practice until they match.</li>
      <li><strong>Approve and issue it</strong> under your document control procedure (QSP-04), then train the people who use it.</li>
    </ol>
    <p class="callout">This is a starting draft written by QMS Tools, not a certified or guaranteed-compliant document. Certification depends on how your system is implemented and audited. Check customer-specific and legal requirements that apply to you.</p>
    <h2>Sources</h2>
    <ul class="sources">
      <li>ISO 9001:2015, <em>Quality management systems: Requirements</em>, with Amendment 1:2024 (climate change). Clause numbers on this page follow this edition.</li>
      <li><a href="https://www.iso.org/standard/9001" rel="nofollow">ISO 9001:2026</a>, published by ISO in September 2026, keeps the same main clause structure and adds emphasis on quality culture, ethical behaviour, risks and opportunities, and change. This draft covers those themes.</li>
      <li>ISO 9000:2015, <em>Fundamentals and vocabulary</em>, for terms such as nonconformity, correction and concession.</li>
    </ul>
  </div>
  <aside class="side">
    <div class="card" style="margin-bottom:16px">
      <h3>Related documents</h3>
      <ul>${(related.length ? related : group.slice(0, 5)).map((d) => `<li><a href="${docUrl(d)}">${esc(d.id)} ${esc(d.title)}</a></li>`).join('')}</ul>
      <p style="margin:10px 0 0"><a href="${HUB}">All ${DOCS.length} ISO 9001 documents →</a></p>
    </div>
    <div class="card" style="margin-bottom:16px">
      <h3>QMS Tools Pro</h3>
      <p>Download every document as Word${DOCS.some((d) => d.register) ? ' and Excel' : ''} with your logo and company name, plus branded reports from every tool. <a href="/pricing/">See plans</a>.</p>
    </div>
  </aside>
</section>
<!--CTA-->
</main>
<!--FOOTER-->
<script type="module" src="/assets/js/lib/isodocs-page.js"></script>
</body>
</html>
`;
}

function hubPage() {
  const title = 'ISO 9001 Document Templates: Manual, Procedures, Forms';
  const desc = `${DOCS.length} free-to-read ISO 9001 drafts: quality manual, policy, procedures, forms and registers, each mapped to its clause. Pro: Word, Excel and PDF.`;
  const byClause = CLAUSES.map(([no, text]) => [no, text, DOCS.filter((d) => d.clauses.some((c) => c === no || c.startsWith(no + '.')))]);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${SITE}${HUB}">
<meta property="og:title" content="ISO 9001 document templates: manual, procedures and forms">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta name="theme-color" content="#12103a">
<link rel="stylesheet" href="/assets/site.css">
${ld({ '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'ISO 9001 document templates', description: desc, url: SITE + HUB, inLanguage: 'en', hasPart: DOCS.map((d) => ({ '@type': 'DigitalDocument', name: `${d.id} ${d.title}`, url: SITE + docUrl(d) })) })}
</head>
<body>
<!--HEADER-->
<div class="page-head"><div class="container">
  <div class="crumbs"><a href="/">All tools</a> / Documentation</div>
  <h1>ISO 9001 document templates</h1>
  <p class="lead">A complete set of ${DOCS.length} drafts for an ISO 9001 quality management system: quality manual, policy, objectives, ${DOCS.filter((d) => d.kind === 'procedure').length} procedures and ${DOCS.filter((d) => d.group === 'Forms and registers').length} forms and registers. Each has a document control header and revision history, and is mapped to the clauses it supports. Read every document free; download them as Word, Excel or PDF with Pro.</p>
</div></div>

<main class="container" data-isodoc-hub>
<div class="card isodoc-bar">
  <details class="isodoc-personal" id="personal">
    <summary><strong>Personalise all documents</strong> <span class="muted">company name, approvals, date and revision. Saved in this browser only.</span></summary>
    <div class="isodoc-fields">
      <div class="field"><label for="p-company">Company name</label><input id="p-company" data-p="company" type="text" maxlength="80" autocomplete="organization"></div>
      <div class="field"><label for="p-preparedBy">Prepared by</label><input id="p-preparedBy" data-p="preparedBy" type="text" maxlength="60" placeholder="Name, role"></div>
      <div class="field"><label for="p-reviewedBy">Reviewed by</label><input id="p-reviewedBy" data-p="reviewedBy" type="text" maxlength="60" placeholder="Name, role"></div>
      <div class="field"><label for="p-approvedBy">Approved by</label><input id="p-approvedBy" data-p="approvedBy" type="text" maxlength="60" placeholder="Name, role"></div>
      <div class="field"><label for="p-effective">Effective date</label><input id="p-effective" data-p="effective" type="date"></div>
      <div class="field"><label for="p-rev">Revision</label><input id="p-rev" data-p="rev" type="text" maxlength="8" placeholder="00"></div>
    </div>
  </details>
  <div class="actions">
    <button type="button" class="btn primary" id="dl-all" data-pro-only><!--ICON:doc-->Download the complete set (ZIP)</button>
  </div>
  <p class="isodoc-pro" id="pro-line"><span class="pro-badge">Pro</span> Reading is free. The ZIP holds ${DOCS.length} Word files and ${DOCS.filter((d) => d.register).length} Excel registers with your company name and logo.</p>
  <div class="alert" id="msg" role="status"></div>
</div>

${GROUPS.map((g) => `<section class="block isodoc-group">
  <div class="section-title"><h2>${esc(g)}</h2><p>${DOCS.filter((d) => d.group === g).length} documents</p></div>
  <div class="guide-list">
${DOCS.filter((d) => d.group === g).map((d) => `    <a class="card isodoc-card" href="${docUrl(d)}"><span class="tag">${esc(d.id)} · ${esc(DOC_KINDS[d.kind])}</span><h3>${esc(d.title)}</h3><p>${esc(fill(d.summary))}</p><span class="clauses">Clauses ${esc(d.clauses.slice(0, 4).join(', '))}${d.clauses.length > 4 ? '…' : ''}</span></a>`).join('\n')}
  </div>
</section>`).join('\n')}

<section class="block guide">
  <div class="prose">
    <h2>Clause map: which document covers what</h2>
    <p>Every clause of ISO 9001 that asks for something to be done is handled by at least one document below. Clause descriptions are our own summaries.</p>
    <div class="table-scroll"><table class="data compact"><thead><tr><th>Clause</th><th>What it is about</th><th>Documents</th></tr></thead><tbody>
${byClause.map(([no, text, docs]) => `<tr><td>${no}</td><td>${esc(text)}</td><td>${docs.map((d) => `<a href="${docUrl(d)}">${d.id}</a>`).join(', ')}</td></tr>`).join('\n')}
    </tbody></table></div>

    <h2>How to build your QMS from these drafts</h2>
    <ol class="steps">
      <li><strong>Start with context and scope</strong> (QSP-01): what your business does, its issues and interested parties. The scope decides which documents you need.</li>
      <li><strong>Write the policy and objectives</strong> (QP-01, QP-02) with top management, and fill in the process table of the quality manual (QM-01).</li>
      <li><strong>Adapt each procedure to how you work.</strong> Replace every highlighted field, delete what you do not do, and keep the documents short enough to be used.</li>
      <li><strong>Issue them under document control</strong> (QSP-04) and list them in the master list (QF-01). Train people on the procedures that affect them.</li>
      <li><strong>Run the system for a few months</strong> so records exist, then hold an internal audit (QSP-15) and a management review (QSP-16) before the certification audit.</li>
    </ol>

    <h2 id="faq">Questions</h2>
    <h3>Are these documents enough to get ISO 9001 certified?</h3>
    <p>No document set is enough on its own. Certification bodies check that your system works in practice: that people follow the procedures and the records prove it. These drafts give you a complete, consistent structure to adapt, which saves most of the writing.</p>
    <h3>Does ISO 9001 require a quality manual or written procedures?</h3>
    <p>Since the 2015 edition, a quality manual and most named procedures are no longer mandatory. The standard asks you to keep the documented information needed for your system to work, plus specific records. Most companies still keep a short manual and procedures because they make training and audits easier.</p>
    <h3>Are they written for ISO 9001:2015 or ISO 9001:2026?</h3>
    <p>Clause numbers follow ISO 9001:2015 with its 2024 climate-change amendment. ISO published ISO 9001:2026 in September 2026 with the same main structure. The drafts already cover its added emphasis on quality culture, ethical behaviour, risks and opportunities, and change management. Check the clause references against the edition you are certified to.</p>
    <h3>Can I edit the downloaded files?</h3>
    <p>Yes. Word and Excel downloads are ordinary, fully editable files with your company name in the header. Highlighted fields show what still needs your input.</p>

    <h2>Sources</h2>
    <ul class="sources">
      <li>ISO 9001:2015, <em>Quality management systems: Requirements</em>, and Amendment 1:2024.</li>
      <li><a href="https://www.iso.org/standard/9001" rel="nofollow">ISO 9001:2026</a>, ISO, September 2026.</li>
      <li>ISO 9000:2015, <em>Fundamentals and vocabulary</em>; ISO 19011:2018, <em>Guidelines for auditing management systems</em>.</li>
      <li>All document text is original to QMS Tools and does not reproduce the standard.</li>
    </ul>
  </div>
  <aside class="side">
    <div class="card" style="margin-bottom:16px">
      <h3>Tools that produce the records</h3>
      <ul><li><a href="/8d-report-builder/">8D report builder</a></li><li><a href="/calibration-due-date-tracker/">Calibration tracker</a></li><li><a href="/fmea-rpn-calculator/">FMEA and Action Priority</a></li><li><a href="/supplier-otd-calculator/">Supplier OTD calculator</a></li><li><a href="/pareto-chart/">Pareto chart</a></li></ul>
    </div>
    <div class="card">
      <h3>QMS Tools Pro</h3>
      <p>Word, Excel and PDF downloads of every document with your logo, plus branded reports from every tool. <a href="/pricing/">See plans</a>.</p>
    </div>
  </aside>
</section>
<!--CTA-->
</main>
<!--FOOTER-->
<script type="module" src="/assets/js/lib/isodocs-page.js"></script>
</body>
</html>
`;
}

/** [{ urlPath, html, srcFile }] for the build. */
export function isoDocPages() {
  return [
    { urlPath: HUB, html: hubPage(), srcFile: 'scripts/isodocs-pages.mjs' },
    ...DOCS.map((d) => ({ urlPath: docUrl(d), html: docPage(d), srcFile: 'src/lib/isodocs-data.js' })),
  ];
}
