// Fishbone (Ishikawa, cause-and-effect) diagram: parsing and SVG layout.
// Method: ASQ, "What is a fishbone diagram?" https://asq.org/quality-resources/fishbone

export const PRESETS = {
  '6M': ['Man (people)', 'Machine', 'Method', 'Material', 'Measurement', 'Mother Nature (environment)'],
  '8P': ['Product', 'Price', 'Place', 'Promotion', 'People', 'Process', 'Physical evidence', 'Productivity'],
  '4S': ['Surroundings', 'Suppliers', 'Systems', 'Skills'],
};

// One cause per line. A line that starts with "-", "*" or two spaces is a sub-cause of the line above.
export function parseCauses(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const sub = /^(\s{2,}|\t|\s*[-*•]\s)/.test(raw);
    const t = raw.replace(/^\s*[-*•]?\s*/, '').trim().slice(0, 120);
    if (!t) continue;
    if (sub && out.length) out[out.length - 1].subs.push(t);
    else out.push({ text: t, subs: [] });
  }
  return out;
}

export function countCauses(bones) {
  return bones.reduce((n, b) => n + b.causes.length + b.causes.reduce((m, c) => m + c.subs.length, 0), 0);
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

// Splits text into lines of at most `n` characters, breaking at spaces.
export function wrap(text, n) {
  const words = String(text).split(/\s+/).filter(Boolean), lines = [];
  let cur = '';
  for (const w of words) {
    if (cur && (cur + ' ' + w).length > n) { lines.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

// bones: [{ name, causes: [{ text, subs }] }]; half go above the spine, half below.
export function fishboneSvg(effect, bones) {
  const top = bones.filter((_, i) => i % 2 === 0), bottom = bones.filter((_, i) => i % 2 === 1);
  const cols = Math.max(top.length, bottom.length, 1);
  const rowsPer = (b) => b.causes.reduce((n, c) => n + 1 + Math.min(c.subs.length, 3), 0);
  const maxRows = Math.max(3, ...bones.map(rowsPer));
  const lineH = 15, boneH = Math.max(120, maxRows * lineH + 40), colW = 260, headW = 170;
  const W = 40 + cols * colW + headW + 20, H = boneH * 2 + 70, spineY = boneH + 35, spineEnd = 40 + cols * colW;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Fishbone diagram" font-family="Inter, Arial, sans-serif" font-size="12">`;
  s += `<rect width="${W}" height="${H}" fill="#fff"/>`;
  s += `<line x1="30" y1="${spineY}" x2="${spineEnd + 4}" y2="${spineY}" stroke="#12103a" stroke-width="3"/>`;
  s += `<path d="M${spineEnd + 4} ${spineY - 8} L${spineEnd + 18} ${spineY} L${spineEnd + 4} ${spineY + 8}z" fill="#12103a"/>`;
  const eff = wrap(effect || 'Effect (problem)', 20).slice(0, 5);
  const hx = spineEnd + 22, hh = Math.max(56, eff.length * 16 + 20);
  s += `<rect x="${hx}" y="${spineY - hh / 2}" width="${headW - 10}" height="${hh}" rx="8" fill="#4f46e5"/>`;
  eff.forEach((l, i) => { s += `<text x="${hx + (headW - 10) / 2}" y="${spineY - (eff.length - 1) * 8 + i * 16 + 4}" text-anchor="middle" fill="#fff" font-weight="700" font-size="13">${esc(l)}</text>`; });
  const drawBone = (b, i, up) => {
    const x2 = 40 + (i + 1) * colW - 20, x1 = x2 - 90, yEnd = up ? 30 : H - 30;
    s += `<line x1="${x1}" y1="${yEnd}" x2="${x2}" y2="${spineY}" stroke="#4f46e5" stroke-width="2"/>`;
    s += `<rect x="${x1 - 80}" y="${up ? yEnd - 24 : yEnd}" width="160" height="22" rx="11" fill="#eef0ff" stroke="#c7c9f7"/>`;
    s += `<text x="${x1}" y="${up ? yEnd - 9 : yEnd + 15}" text-anchor="middle" font-weight="700" fill="#12103a">${esc(clip(b.name, 24))}</text>`;
    let row = 0;
    const lines = [];
    b.causes.forEach((c) => { lines.push({ t: c.text, sub: false }); c.subs.slice(0, 3).forEach((sc) => lines.push({ t: sc, sub: true })); });
    lines.forEach((l) => {
      const frac = (row + 1) / (maxRows + 1), y = up ? yEnd + frac * (spineY - yEnd) : spineY + frac * (yEnd - spineY); // reads top to bottom on both sides
      const xb = x1 + ((y - yEnd) / (spineY - yEnd)) * (x2 - x1);
      const len = l.sub ? 175 : 195, xs = xb - len;
      s += `<line x1="${xs + (l.sub ? 12 : 0)}" y1="${y}" x2="${xb}" y2="${y}" stroke="${l.sub ? '#c9c8d8' : '#8a88b8'}"/>`;
      s += `<text x="${xs + (l.sub ? 14 : 2)}" y="${y - 3}" fill="${l.sub ? '#5b5a72' : '#12103a'}" font-size="${l.sub ? 10.5 : 11.5}">${esc(clip(l.t, l.sub ? 30 : 32))}</text>`;
      row++;
    });
  };
  top.forEach((b, i) => drawBone(b, i, true));
  bottom.forEach((b, i) => drawBone(b, i, false));
  return s + '</svg>';
}
