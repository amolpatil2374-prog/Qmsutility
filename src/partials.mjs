export const SITE = 'https://qmstools.flow360.tech';

export const icons = {
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/></svg>',
  print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9V2h12v7"/><rect x="6" y="14" width="12" height="8"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  gauge: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 14l4-4"/><path d="M3.3 19a10 10 0 1 1 17.4 0"/></svg>',
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 20h18"/><path d="M5 20c1-6 3-14 7-14s6 8 7 14"/></svg>',
  ppm: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/></svg>',
  doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>',
  table: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/></svg>',
  reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
};

export const header = `<div class="print-brand print-only"><strong>QMS Tools by Flow360</strong><span>qmstools.flow360.tech</span></div>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header"><div class="container">
<a class="brand" href="/"><span class="mark">QT</span><span>QMS Tools <small>by Flow360</small></span></a>
<button type="button" class="nav-toggle" aria-expanded="false" aria-controls="site-nav"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span>Menu</span></button>
<nav class="nav" id="site-nav" aria-label="Main">
<a href="/">All tools</a><a href="/control-chart/">SPC</a><a href="/cpk-calculator/">Cp / Cpk</a><a href="/aql-sampling-plan/">AQL</a><a href="/8d-report-builder/">8D</a><a href="/guides/">Guides</a><a href="/workspace/">My workspace</a><a href="/pricing/">Pro</a><a href="/account/" data-account-link>Sign in</a>
<a class="cta" href="https://www.flow360.tech/">Flow360 QMS</a>
</nav></div></header>`;

export const ctaBand = `<div class="cta-band no-print">
<div><h2>Manage quality records in one place</h2><p>Flow360's DocFlow IMS handles document control, defects, CAPA and audits for ISO-certified manufacturers.</p></div>
<a class="btn" href="https://www.flow360.tech/">See Flow360 QMS</a></div>`;

export const footer = `<footer class="site-footer"><div class="container">
<div class="cols">
<div><h2>QMS Tools by Flow360</h2><p>Free tools for quality and manufacturing engineers. Every tool runs in your browser. Nothing you enter is stored on our servers unless you sign in and choose to sync it.</p></div>
<div><h2>Tools</h2><ul><li><a href="/oee-calculator/">OEE calculator</a></li><li><a href="/cpk-calculator/">Cp / Cpk calculator</a></li><li><a href="/ppm-sigma-calculator/">PPM and sigma calculator</a></li><li><a href="/8d-report-builder/">8D report builder</a></li><li><a href="/excel-compare/">Excel / CSV compare</a></li><li><a href="/supplier-otd-calculator/">Supplier OTD calculator</a></li><li><a href="/control-chart/">Control chart maker</a></li><li><a href="/aql-sampling-plan/">AQL sampling plan</a></li><li><a href="/pareto-chart/">Pareto chart</a></li><li><a href="/fishbone-diagram/">Fishbone diagram</a></li><li><a href="/fmea-rpn-calculator/">FMEA and Action Priority</a></li><li><a href="/gauge-rr-calculator/">Gauge R&amp;R calculator</a></li><li><a href="/calibration-due-date-tracker/">Calibration tracker</a></li><li><a href="/measurement-uncertainty-calculator/">Measurement uncertainty</a></li><li><a href="/attribute-agreement-analysis/">Attribute agreement (Pro)</a></li><li><a href="/control-plan-builder/">Control plan builder (Pro)</a></li><li><a href="/spc-dashboard/">SPC dashboard (Pro)</a></li><li><a href="/ppap-pack/">PPAP pack builder (Pro)</a></li><li><a href="/supplier-ppm-dashboard/">Supplier PPM dashboard (Pro)</a></li><li><a href="/cmc-calculator/">CMC calculator (Pro)</a></li><li><a href="/iso-9001-documents/">ISO 9001 documents</a></li><li><a href="/iso-consultant/">Book an ISO consultant</a></li><li><a href="/guides/">Guides</a></li><li><a href="/workspace/">My workspace</a></li></ul></div>
<div><h2>Company</h2><ul><li><a href="https://www.flow360.tech/">Flow360</a></li><li><a href="/pricing/">QMS Tools Pro</a></li><li><a href="/account/">Your account</a></li><li><a href="/pro/">Pro settings</a></li><li><a href="/privacy/">Privacy</a></li><li><a href="/confidentiality/">Confidentiality</a></li><li><a href="/terms/">Terms</a></li><li><a href="/refund-policy/">Refund policy</a></li><li><a href="/contact/">Contact</a></li><li><a href="mailto:connect@flow360.tech">connect@flow360.tech</a></li></ul></div>
</div>
<div class="legal">© 2026 Flow360. Results are for information; check important figures against your own procedures.</div>
</div></footer>
<script type="module" src="/assets/js/lib/pro-boot.js"></script>
<script type="module" src="/assets/js/lib/site-ui.js"></script>`;
