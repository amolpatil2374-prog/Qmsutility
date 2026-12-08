// Illustrative data for the SPC dashboard: 2 parts, 4 characteristics, 25 subgroups each.
// Generated from a fixed seed so the page, the worked example and the tests agree.
function rng(seed) { let s = seed >>> 0; return () => { s = (1664525 * s + 1013904223) >>> 0; return s / 2 ** 32; }; }
function normal(r) { const u = Math.max(r(), 1e-12), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
const r4 = (x) => Math.round(x * 1000) / 1000;
export function exampleRows() {
  const r = rng(20261208);
  const out = [['Part', 'Characteristic', 'Subgroup', 'Value', 'LSL', 'USL']];
  const spec = [
    // part, characteristic, mean, sd, subgroup size, LSL, USL, shift(after subgroup, amount)
    ['4471 Output shaft', 'Bearing seat Ø (mm)', 25.000, 0.0022, 5, 24.990, 25.010, null],
    ['4471 Output shaft', 'Length (mm)', 152.00, 0.06, 5, 151.50, 152.50, [20, 0.12]],
    ['5520 Housing', 'Bore Ø (mm)', 40.012, 0.0045, 1, 40.000, 40.025, null],
    ['5520 Housing', 'Flatness (mm)', 0.020, 0.004, 1, null, 0.050, null],
  ];
  for (const [part, name, m, sd, n, lsl, usl, shift] of spec) {
    for (let g = 1; g <= 25; g++) {
      const mu = shift && g > shift[0] ? m + shift[1] : m;
      for (let k = 0; k < n; k++) out.push([part, name, `${g}`, r4(mu + sd * normal(r)), lsl ?? '', usl ?? '']);
    }
  }
  return out.map((row) => row.join('\t')).join('\n');
}
