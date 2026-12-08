// Loaded on every page (see src/partials.mjs). Applies Pro branding to Excel exports and to the
// printed / PDF page header when Pro is active in this browser, and marks Pro-only areas.
import { proStatus, savedBrand, brandForExport, LAUNCH_FREE } from './pro.js';
import { setBrand } from './xlsx.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export const ready = (async () => {
  const status = await proStatus();
  document.documentElement.dataset.pro = status.active ? status.via : 'off';
  const brand = status.active ? savedBrand() : null;
  setBrand(brand ? brandForExport(brand) : null);
  const head = document.querySelector('.print-brand');
  if (head && brand) {
    head.classList.add('branded');
    head.innerHTML = `<span class="pb-left">${brand.logo ? `<img src="${brand.logo.dataUrl}" alt="" height="40">` : ''}<strong>${esc(brand.company)}</strong>${brand.site ? `<span>${esc(brand.site)}</span>` : ''}</span>`
      + `<span>${[brand.docNo && `Doc ${esc(brand.docNo)}`, brand.rev && `Rev ${esc(brand.rev)}`, new Date().toISOString().slice(0, 10)].filter(Boolean).join(' · ')}</span>`;
  }
  // Pro-only tools: <div data-pro-gate> shows a notice; content stays usable while launch is free.
  for (const el of document.querySelectorAll('[data-pro-gate]')) {
    el.innerHTML = status.active
      ? (status.via === 'launch' && LAUNCH_FREE
        ? '<span class="pro-badge">Pro</span> Free during launch. <a href="/pricing/">See Pro plans</a>.'
        : `<span class="pro-badge">Pro</span> Active until ${esc(status.exp)}. <a href="/pro/">Branding settings</a>.`)
      : '<span class="pro-badge">Pro</span> This is a Pro tool. <a href="/pricing/">Get a Pro pass</a> or <a href="/pro/">enter your pass</a>.';
    el.hidden = false;
  }
  if (!status.active) document.querySelectorAll('[data-pro-only]').forEach((b) => { b.disabled = true; b.title = 'Needs a Pro pass'; });
  return status;
})();
