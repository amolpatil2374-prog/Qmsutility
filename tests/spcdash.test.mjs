import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLong, analyseChar, dashboard } from '../src/lib/spcdash.js';
import { xbarR, individuals } from '../src/lib/spc.js';

const rows = (part, ch, data, lsl = '', usl = '') => data.flatMap((g, i) => g.map((v) => [part, ch, `S${i + 1}`, v, lsl, usl].join('\t')));

test('groups long rows by part and characteristic, keeping subgroup order', () => {
  const t = ['Part\tChar\tSubgroup\tValue\tLSL\tUSL', ...rows('A', 'Dia', [[10, 10.2], [10.1, 9.9]], 9, 11), ...rows('B', 'Len', [[5], [5.1], [5.2]])].join('\n');
  const p = parseLong(t);
  assert.ok(p.ok);
  assert.equal(p.chars.length, 2);
  assert.deepEqual(p.chars[0].subgroups, [[10, 10.2], [10.1, 9.9]]);
  assert.equal(p.chars[0].lsl, 9); assert.equal(p.chars[0].usl, 11);
  assert.deepEqual(p.chars[1].subgroups, [[5], [5.1], [5.2]]);
});

test('subgrouped data uses X-bar R limits identical to the control chart tool; single values use I-MR', () => {
  const sg = [[10, 10.2, 10.1], [9.9, 10.0, 10.1], [10.2, 10.3, 10.1], [10.0, 9.8, 10.1], [10.1, 10.0, 10.2]];
  const a = analyseChar({ part: 'A', name: 'Dia', lsl: null, usl: null, subgroups: sg });
  assert.equal(a.kind, 'X̄-R'); assert.deepEqual(a.chart.x, xbarR(sg).x);
  const v = [5, 5.2, 5.1, 4.9, 5.0, 5.1];
  const b = analyseChar({ part: 'B', name: 'Len', lsl: null, usl: null, subgroups: v.map((x) => [x]) });
  assert.equal(b.kind, 'I-MR'); assert.deepEqual(b.chart.x, individuals(v).x);
});

test('status: a recent point beyond the limit is an alarm; an old one is watch; stable is ok', () => {
  const base = [10, 10.1, 9.9, 10, 10.1, 9.9, 10, 10.1, 9.9, 10, 10.1, 9.9, 10, 10.1, 9.9, 10, 10.1, 9.9, 10, 10.1];
  const mk = (vals) => analyseChar({ part: 'P', name: 'C', lsl: null, usl: null, subgroups: vals.map((x) => [x]) });
  assert.equal(mk(base).status, 'ok');
  const late = [...base]; late[19] = 11;
  assert.equal(mk(late).status, 'alarm');
  const early = [...base]; early[2] = 11;
  const e = mk(early);
  assert.equal(e.status, 'watch'); assert.ok(e.reasons.includes('Beyond a control limit'));
});

test('a value out of specification is always an alarm, and low Cpk is watch', () => {
  const vals = [10, 10.1, 9.9, 10, 10.1, 9.9, 10, 10.1, 9.9, 10];
  const oos = analyseChar({ part: 'P', name: 'C', lsl: 9.95, usl: 10.5, subgroups: vals.map((x) => [x]) });
  assert.equal(oos.status, 'alarm'); assert.ok(oos.outOfSpec > 0);
  const low = analyseChar({ part: 'P', name: 'C', lsl: 9.7, usl: 10.3, subgroups: vals.map((x) => [x]) });
  assert.ok(low.cap.cpk < 1.33); assert.equal(low.status, 'watch');
});

test('dashboard ranks alarms first and counts each status', () => {
  const ok = { part: 'A', name: 'ok', lsl: null, usl: null, subgroups: [10, 10.1, 9.9, 10, 10.1].map((x) => [x]) };
  const bad = { part: 'B', name: 'bad', lsl: 9, usl: 10.05, subgroups: [10, 10.1, 9.9, 10, 10.1].map((x) => [x]) };
  const d = dashboard([ok, bad]);
  assert.equal(d.ranked[0].name, 'bad'); assert.equal(d.alarm, 1); assert.equal(d.ok, 1);
});

import { exampleRows } from '../src/lib/spcdash-example.js';
test('the illustrative example gives the results quoted on the page', () => {
  const d = dashboard(parseLong(exampleRows()).chars);
  const by = Object.fromEntries(d.items.map((i) => [i.name, i]));
  const len = by['Length (mm)'], bore = by['Bore Ø (mm)'], flat = by['Flatness (mm)'], seat = by['Bearing seat Ø (mm)'];
  assert.equal(len.status, 'alarm'); assert.equal(len.chart.x.ucl.toFixed(3), '152.118');
  assert.deepEqual([21, 22, 23, 24, 25].map((k) => len.points[k - 1] > len.chart.x.ucl), [true, true, true, true, true]);
  assert.equal(len.outOfSpec, 0);
  assert.equal(bore.status, 'watch'); assert.equal(bore.cap.cpk.toFixed(2), '0.71');
  assert.equal(flat.status, 'alarm'); assert.ok(flat.signalAt[23] && flat.reasons.includes('Moving range above its limit'));
  assert.equal(seat.status, 'ok'); assert.equal(seat.cap.cpk.toFixed(2), '1.34');
});
