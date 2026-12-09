// Formatted Excel workbooks for the calculators. Results are written as values only (the
// writer drops the formula text); { f, v } cells keep the Excel equivalent next to each value
// as documentation in the code.
import { writeXlsx, reportSheetWithRefs, reportSheet, dataSheet, colName, toneStyle } from './xlsx.js';
import { dpmoFromSigma } from './sigma.js';
import { DISCIPLINES, META_FIELDS, W2H, TABLES, progress, sectionLabel, sectionIncluded, customFields } from './eightd.js';

const today = () => new Date().toISOString().slice(0, 10);
const wideLabels = (sheet) => { sheet.widths[0] = 46; return sheet; };

// ---------- OEE ----------
export function oeeWorkbook(v, r) {
  const sheet = wideLabels(reportSheetWithRefs((R) => ({ name: 'OEE', title: 'OEE calculation', width: 4, blocks: [
    { heading: 'Inputs', kv: [
      ['Planned production time (min)', v.planned, 'dec2', null, 'pl'], ['Downtime (min)', v.downtime, 'dec2', null, 'dt'],
      ['Ideal cycle time (s per piece)', v.cycle, 'dec3', null, 'ct'], ['Total pieces', v.total, 'int', null, 'tot'], ['Good pieces', v.good, 'int', null, 'good']] },
    { heading: 'Results', kv: [
      ['Run time (min) = planned − downtime', { f: `${R.pl}-${R.dt}`, v: r.runMinutes }, 'dec2', null, 'run'],
      ['Availability = run ÷ planned', { f: `IFERROR(${R.run}/${R.pl},"")`, v: r.availability }, 'pct', null, 'a'],
      ['Performance = ideal cycle × total ÷ run', { f: `IFERROR(${R.ct}*${R.tot}/60/${R.run},"")`, v: r.performance }, 'pct', null, 'p'],
      ['Quality = good ÷ total', { f: `IFERROR(${R.good}/${R.tot},"")`, v: r.quality }, 'pct', null, 'q'],
      ['OEE = availability × performance × quality', { f: `IFERROR(${R.a}*${R.p}*${R.q},"")`, v: r.oee }, 'pct', null, 'oee']] },
    { heading: 'Where the planned time went', key: 'loss', columns: [{ header: 'Category', width: 40 }, { header: 'Minutes', fmt: 'dec2', width: 14 }, { header: 'Share of planned', fmt: 'pct', width: 18 }],
      rows: [
        ['Fully productive time', { f: `${R.ct}*${R.good}/60`, v: r.losses.fullyProductiveMinutes }],
        ['Lost to downtime (availability)', { f: `${R.dt}`, v: r.losses.availabilityMinutes }],
        ['Lost to slow running (performance)', { f: `${R.run}-${R.ct}*${R.tot}/60`, v: r.losses.performanceMinutes }],
        ['Lost to defects (quality)', { f: `${R.ct}*(${R.tot}-${R.good})/60`, v: r.losses.qualityMinutes }],
      ].map((row, i) => [...row, { f: `IFERROR(B${(R.loss || 0) + i}/${R.pl},"")`, v: row[1].v / v.planned }]) },
    { text: 'Formulas: Evocon, "How to calculate OEE". Fully productive time = good pieces × ideal cycle time; the four rows add up to the planned time.' },
    ...(r.losses.speedGainMinutes > 0 ? [{ text: `Performance is above 100%: the machine ran ${r.losses.speedGainMinutes.toFixed(2)} min faster than the ideal cycle time allows, so slow-running loss is shown as 0. Check the ideal cycle time.` }] : []),
  ] })));
  return writeXlsx([sheet], { title: 'OEE calculation' });
}

// ---------- Cp / Cpk ----------
// extra: { characteristic: { part, partName, name, unit, customer }, minimum, subgroupOf: [subgroup no. per value] }
export function cpkWorkbook(values, lsl, usl, r, extra = {}) {
  const n = values.length, last = n + 1;
  const sub = extra.subgroupOf || null;
  const mkData = (R) => dataSheet({ name: 'Data', columns: [{ header: 'Measurement', fmt: 'dec4', width: 14 }, { header: 'Moving range', fmt: 'dec4', width: 14 }, { header: 'LSL', fmt: 'dec4' }, { header: 'USL', fmt: 'dec4' }, { header: 'Point', fmt: 'int' }, ...(sub ? [{ header: 'Subgroup', fmt: 'int' }] : [])],
    rows: values.map((x, i) => [x, i ? { f: `ABS(A${i + 2}-A${i + 1})`, v: Math.abs(x - values[i - 1]) } : null,
      lsl === null ? null : { f: `Summary!${R.lsl}`, v: lsl }, usl === null ? null : { f: `Summary!${R.usl}`, v: usl }, i + 1, ...(sub ? [sub[i]] : [])]) });
  const s = r.stats;
  const c = extra.characteristic || {};
  const min = Number.isFinite(extra.minimum) ? extra.minimum : null;
  const side = (R, sig, which) => which === 'u' ? `IF(${R.usl}="","",(${R.usl}-${R.mean})/(3*${sig}))` : `IF(${R.lsl}="","",(${R.mean}-${R.lsl})/(3*${sig}))`;
  const pass = min === null ? null : r.cpk >= min && r.ppk >= min;
  const ppmVal = (x) => (x === null || x === undefined ? '' : x);
  const study = [['Part number', c.part || ''], ['Part name', c.partName || ''], ['Characteristic', c.name ? (c.unit ? `${c.name} (${c.unit})` : c.name) : ''], ['Customer', c.customer || '']].filter((x) => x[1] !== '');
  const sheet = wideLabels(reportSheetWithRefs((R) => ({ name: 'Summary', title: 'Process capability study (Cp, Cpk, Pp, Ppk)', width: 6, blocks: [
    ...(study.length ? [{ heading: 'Study', kv: study }] : []),
    { heading: 'Specification', kv: [['Lower spec limit (LSL)', lsl ?? '', 'dec4', null, 'lsl'], ['Upper spec limit (USL)', usl ?? '', 'dec4', null, 'usl']] },
    ...(min === null ? [] : [{ heading: 'Requirement', kv: [
      ['Required minimum for Cpk and Ppk', min, 'dec2'],
      ['Result', pass ? 'Meets the requirement' : 'Below the requirement', 'text', toneStyle(pass ? 'good' : 'bad')]] }]),
    { heading: 'Statistics', kv: [
      ['Values (n)', { f: `COUNT(Data!$A$2:$A$${last})`, v: n }, 'int', null, 'n'],
      ...(s.subgroups ? [['Subgroups × size', `${s.subgroups} × ${s.subgroupSize}`]] : []),
      ['Mean', { f: `AVERAGE(Data!$A$2:$A$${last})`, v: s.mean }, 'dec4', null, 'mean'],
      ['Overall σ (sample standard deviation)', { f: `STDEV(Data!$A$2:$A$${last})`, v: s.overallSigma }, 'dec4', null, 'so'],
      ...(s.rBar !== undefined
        ? [['Average subgroup range R̄', s.rBar, 'dec4'], [`Within σ: ${s.withinMethod}`, s.withinSigma, 'dec4', null, 'sw']]
        : [['Average moving range MR̄', { f: `AVERAGE(Data!$B$3:$B$${last})`, v: s.avgMovingRange }, 'dec4', null, 'mr'],
          ['Within σ = MR̄ ÷ 1.128', { f: `${R.mr}/1.128`, v: s.withinSigma }, 'dec4', null, 'sw']])] },
    { heading: 'Capability indices', kv: [
      ['Cp = (USL − LSL) ÷ 6σ within', { f: `IF(OR(${R.usl}="",${R.lsl}=""),"",(${R.usl}-${R.lsl})/(6*${R.sw}))`, v: r.cp ?? '' }, 'dec2'],
      ['Cpu', { f: side(R, R.sw, 'u'), v: r.cpu ?? '' }, 'dec2', null, 'cpu'], ['Cpl', { f: side(R, R.sw, 'l'), v: r.cpl ?? '' }, 'dec2', null, 'cpl'],
      ['Cpk = min(Cpu, Cpl)', { f: `MIN(${R.cpu},${R.cpl})`, v: r.cpk }, 'dec2'],
      ['Pp = (USL − LSL) ÷ 6σ overall', { f: `IF(OR(${R.usl}="",${R.lsl}=""),"",(${R.usl}-${R.lsl})/(6*${R.so}))`, v: r.pp ?? '' }, 'dec2'],
      ['Ppu', { f: side(R, R.so, 'u'), v: r.ppu ?? '' }, 'dec2', null, 'ppu'], ['Ppl', { f: side(R, R.so, 'l'), v: r.ppl ?? '' }, 'dec2', null, 'ppl'],
      ['Ppk = min(Ppu, Ppl)', { f: `MIN(${R.ppu},${R.ppl})`, v: r.ppk }, 'dec2']] },
    { heading: 'Parts per million outside the limits', kv: [
      ['Observed in this data', ppmVal(r.observedPpm), 'dec2'],
      ['Expected, within σ (short-term)', ppmVal(r.ppmWithin?.total), 'dec2'],
      ['Expected, overall σ (long-term)', ppmVal(r.ppmOverall?.total), 'dec2']] },
    ...(r.normality ? [{ heading: 'Normality check (Anderson-Darling)', kv: [
      ['A² adjusted for sample size', r.normality.a2star, 'dec4'],
      ['Critical value at 5%', r.normality.critical, 'dec3'],
      ['Conclusion', r.normality.normal ? 'No evidence against normality' : 'Data do not look normal: indices and PPM may mislead', 'text', toneStyle(r.normality.normal ? 'good' : 'warn')]] }] : []),
    { chart: { title: 'Measurements against specification', sheetRef: 'Data', xRange: `$E$2:$E$${last}`, xTitle: 'Point in time order', series: [
      { name: 'Measurement', range: `$A$2:$A$${last}`, marker: true },
      ...(lsl === null ? [] : [{ name: 'LSL', range: `$C$2:$C$${last}`, color: 'C0362C', dash: true }]),
      ...(usl === null ? [] : [{ name: 'USL', range: `$D$2:$D$${last}`, color: 'C0362C', dash: true }])] } },
    { text: 'Sources: NIST/SEMATECH e-Handbook 6.1.6 (Cp, Cpk), 6.3.2.1 and 6.3.2.2 (within sigma from R̄ ÷ d2 or MR̄ ÷ 1.128), 1.3.5.14 (Anderson-Darling). Expected PPM assumes a normal distribution.' },
  ] })));
  return writeXlsx([sheet, mkData(sheet.refs)], { title: 'Process capability' });
}

// ---------- PPM and sigma ----------
export function ppmWorkbook(v, r, shift) {
  const sheet = wideLabels(reportSheetWithRefs((R) => ({ name: 'PPM and sigma', title: 'Rejection PPM, DPMO and sigma level', width: 4, blocks: [
    { heading: 'Inputs', kv: [
      ['Units inspected', v.units, 'int', null, 'u'], ['Rejected units', v.rejected, 'int', null, 'rej'],
      ['Total defects', r.defects, 'int', null, 'd'], ['Opportunities per unit', v.opps || 1, 'int', null, 'o'], ['Sigma shift', shift, 'dec2', null, 'sh']] },
    { heading: 'Results', kv: [
      ['Rejection PPM = rejected ÷ units × 1,000,000', { f: `${R.rej}/${R.u}*1000000`, v: r.ppm }, 'int'],
      ['First pass yield = 1 − rejected ÷ units', { f: `1-${R.rej}/${R.u}`, v: r.firstPassYield }, 'pct2'],
      ['DPU = defects ÷ units', { f: `${R.d}/${R.u}`, v: r.dpu }, 'dec4'],
      ['DPO = defects ÷ (units × opportunities)', { f: `${R.d}/(${R.u}*${R.o})`, v: r.dpo }, 'dec4', null, 'dpo'],
      ['DPMO = DPO × 1,000,000', { f: `${R.dpo}*1000000`, v: r.dpmo }, 'int'],
      ['Sigma level = NORMSINV(1 − DPO) + shift', { f: `IF(OR(${R.dpo}<=0,${R.dpo}>=1),"n/a",NORMSINV(1-${R.dpo})+${R.sh})`, v: r.sigma ?? 'n/a' }, 'dec2']] },
    { heading: 'Sigma scale', columns: [{ header: 'Sigma level', fmt: 'int', width: 14 }, { header: 'DPMO', fmt: 'dec2', width: 16 }, { header: 'Yield', fmt: 'pct2', width: 14 }],
      key: 'tab', rows: [2, 3, 4, 5, 6].map((s, i) => [s, { f: `(1-NORMSDIST(A${(R.tab || 0) + i}-${R.sh}))*1000000`, v: dpmoFromSigma(s, shift) }, { f: `1-B${(R.tab || 0) + i}/1000000`, v: 1 - dpmoFromSigma(s, shift) / 1e6 }]),
      rowStyle: (row) => (r.sigma !== null && r.sigma >= row[0] && r.sigma < row[0] + 1 ? 'warn' : null) },
    { text: 'Formulas: iSixSigma, "Process Sigma Calculator Assumptions". Sigma table with the 1.5 shift matches the standard Six Sigma table (3σ = 66,807 DPMO, 6σ = 3.4 DPMO).' },
  ] })));
  return writeXlsx([sheet], { title: 'PPM and sigma' });
}

// ---------- 8D report ----------
export function eightdWorkbook(rep, layout = null) {
  const p = progress(rep);
  const filled = (x) => Object.values(x).some((v) => String(v ?? '').trim() !== '');
  const tbl = (name) => {
    const def = TABLES[name];
    return { columns: def.cols.map(([k, l]) => ({ header: l, fmt: /due|done/.test(k) ? 'text' : 'wrap', width: k === 'action' || k === 'verification' || k === 'result' ? 40 : 16 })),
      rows: rep[name].filter(filled).map((x) => def.cols.map(([k]) => x[k])) };
  };
  const ids = DISCIPLINES.map((d) => d.id).filter((id) => sectionIncluded(layout, id));
  const done = ids.filter((id) => p.steps[id]).length;
  const head = (id) => sectionLabel(layout, id, DISCIPLINES.find((d) => d.id === id).title);
  const body = {
    d0: () => [{ heading: head('d0'), kv: [['Emergency response actions', rep.d0.emergency], ['Why an 8D is needed', rep.d0.need]] }],
    d1: () => [{ heading: head('d1'), ...tbl('team') }],
    d2: () => [{ heading: head('d2'), kv: [...W2H.map(([k, l]) => [l, rep.d2[k]]), ['Problem statement', rep.d2.statement]] }],
    d3: () => [{ heading: head('d3'), ...tbl('containment') }, { kv: [['How containment was verified', rep.d3.verification]] }],
    d4: () => [{ heading: head('d4'), kv: [['Root cause: why it occurred', rep.d4.occurrence], ['Escape point: why it was not detected', rep.d4.escape],
      ...rep.d4.whys.map((w, i) => [`Why ${i + 1}`, w]).filter(([, w]) => String(w).trim()), ['How the root cause was verified', rep.d4.verification]] }],
    d5: () => [{ heading: head('d5'), ...tbl('actions') }, { kv: [['How the actions were verified before full use', rep.d5.verification]] }],
    d6: () => [{ heading: head('d6'), kv: [['Validation results', rep.d6.validation], ['Containment removed on', rep.d6.containmentRemoved]] }],
    d7: () => [{ heading: head('d7'), kv: [['Systemic actions', rep.d7.actions], ['Documents updated', rep.d7.docs.join(', ')]] }],
    d8: () => [{ heading: head('d8'), kv: [['Team recognition', rep.d8.recognition], ['Closed on', rep.d8.closedDate], ['Approved by', rep.d8.approvedBy]] }],
  };
  const blocks = [
    { heading: sectionLabel(layout, 'meta', 'Report details'), kv: [...(layout?.customer ? [['Customer layout', layout.customer]] : []), ...META_FIELDS.map(([k, l]) => [l, rep.meta[k]]),
      ...customFields(rep, layout), ['Completed disciplines', `${done} of ${ids.length}`, 'text', toneStyle(done === ids.length ? 'good' : 'warn')]] },
    ...ids.flatMap((id) => body[id]()),
  ];
  const missing = ids.filter((id) => !p.steps[id]).map(head);
  if (missing.length) blocks.push({ text: `Not yet complete: ${missing.join('; ')}.` });
  const docTitle = layout?.docTitle || '8D report';
  const sheet = reportSheet({ name: docTitle.replace(/[\[\]:*?/\\]/g, ' ').trim().slice(0, 31) || '8D report', title: `${docTitle}${rep.meta.reportNo ? ' ' + rep.meta.reportNo : ''}${rep.meta.title ? ': ' + rep.meta.title : ''}`, width: 6, landscape: false, blocks });
  // Long free-text answers: give their rows room to wrap.
  sheet.rows.forEach((row, i) => { const t = String(row?.[1] ?? ''); if (t.length > 60 && !sheet.rowHeights[i]) sheet.rowHeights[i] = Math.min(120, 15 * Math.ceil(t.length / 90)); });
  sheet.widths = [32, 24, 16, 14, 14, 36];
  return writeXlsx([sheet], { title: docTitle });
}

// ---------- Compare / duplicates ----------
export function compareWorkbook({ kind, summary, sheets }) {
  const rep = reportSheet({ name: 'Summary', title: kind === 'compare' ? 'File comparison report' : 'Duplicate rows report', width: 3,
    blocks: [{ heading: 'Summary', kv: summary.slice(1).map(([k, v]) => [k, v, typeof v === 'number' ? 'int' : 'wrap']) },
      { text: 'Files were compared in the browser with QMS Tools; nothing was uploaded. Each result is on its own sheet with filters on the header row.' }] });
  const data = sheets.map((s) => dataSheet({ name: s.label.replace(/\s*\(.*\)$/, ''), columns: s.headers.map((h, i) => ({ header: h, fmt: /^Row/.test(h) || h === 'Group' ? 'int' : 'text', width: Math.min(40, Math.max(10, String(h).length + 4, ...s.rows.slice(0, 200).map((r) => String(r[i] ?? '').length + 2))) })), rows: s.rows }));
  return writeXlsx([rep, ...data], { title: rep.rows[0][0] });
}

export { today, colName };
