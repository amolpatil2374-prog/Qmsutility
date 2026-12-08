// Small browser helpers shared by the tool pages.
export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const fmtNum = (x, d = 0) => (Number.isFinite(x) ? x.toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d }) : '–');
export const fmtPct = (x, d = 1) => (Number.isFinite(x) ? (x * 100).toFixed(d) + '%' : '–');
export const today = () => new Date().toISOString().slice(0, 10);

export function download(data, name, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function msg(el, text, cls = '') { el.className = 'alert ' + cls; el.textContent = text || ''; }

export async function copyText(btn, text, onFail) {
  try {
    await navigator.clipboard.writeText(text);
    const label = btn.lastChild.textContent; btn.lastChild.textContent = 'Copied';
    setTimeout(() => (btn.lastChild.textContent = label), 1500);
  } catch { onFail && onFail(); }
}

// Segmented control: buttons with data-mode inside el. Calls onChange(mode).
export function segmented(el, onChange) {
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]');
    if (!b) return;
    el.querySelectorAll('[data-mode]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    onChange(b.dataset.mode);
  });
}
