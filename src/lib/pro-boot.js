// Loaded on every page (see src/partials.mjs). Applies Pro branding to Excel exports and to the
// printed / PDF page header when Pro is active in this browser, and marks Pro-only areas.
// For signed-in users it also syncs browser data with the account, takes the Pro pass from the
// account and counts which tools are used. Signed-out visitors make no server calls.
import { proStatus, savedBrand, brandForExport, savedPass, savePass, freeNow, payConfig, PRO_FREE } from './pro.js';
import { setBrand } from './xlsx.js';
import { hasSession, getMe, startSync, recordUsage } from './account.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const loadedAt = Date.now();
let touched = false;
for (const ev of ['pointerdown', 'keydown', 'input']) addEventListener(ev, () => { touched = true; }, { once: true, capture: true });

function syncedNotice(keys) {
  // Data changed on another device. Reload straight away if the visitor has not started working on
  // this page yet (at most once per 30 s), otherwise offer a reload so the page shows the new data.
  let last = 0; try { last = Number(sessionStorage.getItem('qt_sync_reload') || 0); } catch { /* ignore */ }
  if (!touched && Date.now() - loadedAt < 8000 && Date.now() - last > 30000) {
    try { sessionStorage.setItem('qt_sync_reload', String(Date.now())); } catch { /* ignore */ }
    location.reload();
    return;
  }
  if (document.querySelector('.sync-toast')) return;
  const t = document.createElement('div');
  t.className = 'sync-toast no-print'; t.setAttribute('role', 'status');
  t.innerHTML = 'Updated from your account on another device. <button type="button" class="btn small">Reload page</button>';
  t.querySelector('button').onclick = () => location.reload();
  document.body.appendChild(t);
  void keys;
}

async function account() {
  if (!hasSession()) return null;
  const me = await Promise.race([getMe(), new Promise((r) => setTimeout(() => r(null), 4000))]);
  const link = document.querySelector('[data-account-link]');
  if (link && me) { link.textContent = 'Account'; link.title = me.user.email; }
  if (!me) return null;
  if (me.pro?.pass && me.pro.pass !== savedPass()) savePass(me.pro.pass);
  if (me.user.consentCurrent) {
    const tool = document.querySelector('[data-tool]')?.dataset.tool;
    if (tool) recordUsage(tool);
    startSync(me, { onChange: syncedNotice }).catch(() => {});
  }
  return me;
}

export const ready = (async () => {
  try { await account(); } catch { /* the page works without the account */ }
  const free = PRO_FREE === 'until-live' ? freeNow(await payConfig()) : freeNow(null);
  const status = await proStatus({ launchFree: free });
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
      ? (status.via === 'launch'
        ? '<span class="pro-badge">Pro</span> Free during launch. <a href="/pricing/">See Pro plans</a>.'
        : `<span class="pro-badge">Pro</span> Active until ${esc(status.exp)}. <a href="/pro/">Branding settings</a>.`)
      : '<span class="pro-badge">Pro</span> This is a Pro tool. <a href="/pricing/">Get a Pro pass</a> or <a href="/pro/">enter your pass</a>.';
    el.hidden = false;
  }
  if (!status.active) document.querySelectorAll('[data-pro-only]').forEach((b) => { b.disabled = true; b.title = 'Needs a Pro pass'; });
  return status;
})();
