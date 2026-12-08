// Small SVG line chart used by the control chart and sampling plan tools. No library.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// series: [{ points: [[x, y]], color, dots?: boolean, step?: boolean, flags?: boolean[] }]
// hlines: [{ y, label, color, dash }]; stepLines: [{ points: [[x, y]], color, dash }] (for varying limits)
export function lineChart({ series = [], hlines = [], stepLines = [], xLabel = '', yLabel = '', width = 640, height = 260, yFmt = (v) => v, xFmt = (v) => v, title = 'Chart', yMin = null, yMax = null, xTicks = null }) {
  const L = 56, R = 70, T = 12, B = 36;
  const xs = series.flatMap((s) => s.points.map((p) => p[0]));
  const ys = [...series.flatMap((s) => s.points.map((p) => p[1])), ...hlines.map((h) => h.y), ...stepLines.flatMap((s) => s.points.map((p) => p[1]))].filter(Number.isFinite);
  if (!xs.length) return '';
  let x0 = Math.min(...xs), x1 = Math.max(...xs);
  if (x0 === x1) { x0 -= 1; x1 += 1; }
  let y0 = yMin ?? Math.min(...ys), y1 = yMax ?? Math.max(...ys);
  if (y0 === y1) { y0 -= 1; y1 += 1; }
  const pad = (y1 - y0) * 0.08;
  if (yMin === null) y0 -= pad;
  if (yMax === null) y1 += pad;
  const W = width - L - R, H = height - T - B;
  const sx = (x) => L + ((x - x0) / (x1 - x0)) * W;
  const sy = (y) => T + (1 - (y - y0) / (y1 - y0)) * H;
  let s = `<svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="${esc(title)}">`;
  s += `<rect x="${L}" y="${T}" width="${W}" height="${H}" fill="#fbfbff" stroke="#e4e3ee"/>`;
  for (let i = 0; i <= 4; i++) {
    const v = y0 + ((y1 - y0) * i) / 4;
    s += `<text x="${L - 6}" y="${sy(v) + 4}" text-anchor="end">${esc(yFmt(v))}</text>`;
  }
  const ticks = xTicks || [x0, (x0 + x1) / 2, x1];
  for (const t of ticks) s += `<text x="${sx(t)}" y="${T + H + 16}" text-anchor="middle">${esc(xFmt(t))}</text>`;
  if (xLabel) s += `<text x="${L + W / 2}" y="${height - 4}" text-anchor="middle">${esc(xLabel)}</text>`;
  if (yLabel) s += `<text x="12" y="${T + H / 2}" text-anchor="middle" transform="rotate(-90 12 ${T + H / 2})">${esc(yLabel)}</text>`;
  for (const h of hlines) {
    if (!Number.isFinite(h.y)) continue;
    s += `<line x1="${L}" x2="${L + W}" y1="${sy(h.y)}" y2="${sy(h.y)}" stroke="${h.color}" stroke-width="1.5"${h.dash ? ' stroke-dasharray="5 4"' : ''}/>`;
    s += `<text x="${L + W + 4}" y="${sy(h.y) + 4}" style="fill:${h.color}">${esc(h.label)}</text>`;
  }
  for (const st of stepLines) {
    const d = st.points.map((p, i) => `${i ? 'L' : 'M'}${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`).join(' ');
    s += `<path d="${d}" fill="none" stroke="${st.color}" stroke-width="1.5"${st.dash ? ' stroke-dasharray="5 4"' : ''}/>`;
  }
  for (const se of series) {
    const d = se.points.map((p, i) => `${i ? 'L' : 'M'}${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`).join(' ');
    s += `<path d="${d}" fill="none" stroke="${se.color}" stroke-width="2"/>`;
    if (se.dots) se.points.forEach((p, i) => {
      const bad = se.flags && se.flags[i];
      s += `<circle cx="${sx(p[0]).toFixed(1)}" cy="${sy(p[1]).toFixed(1)}" r="${bad ? 4.5 : 3}" fill="${bad ? '#c0362c' : se.color}"><title>${esc(xFmt(p[0]))}: ${esc(yFmt(p[1]))}</title></circle>`;
    });
  }
  return s + '</svg>';
}
