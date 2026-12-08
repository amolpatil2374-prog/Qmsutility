import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCauses, countCauses, fishboneSvg, wrap, PRESETS } from '../src/lib/fishbone.js';

test('parses causes and sub-causes', () => {
  const c = parseCauses('Boring bar wear\n- Tool life counter not set\n  No spare bar\nSpindle runout\n\n* stray');
  assert.deepEqual(c, [
    { text: 'Boring bar wear', subs: ['Tool life counter not set', 'No spare bar'] },
    { text: 'Spindle runout', subs: ['stray'] },
  ]);
  assert.deepEqual(parseCauses('- orphan'), [{ text: 'orphan', subs: [] }]);
});

test('counts causes and escapes text in the SVG', () => {
  const bones = [{ name: 'Machine', causes: parseCauses('A\n- a1\nB') }, { name: 'M<e>thod', causes: [] }];
  assert.equal(countCauses(bones), 3);
  const svg = fishboneSvg('Bore & oversize', bones);
  assert.match(svg, /Bore &amp; oversize/);
  assert.match(svg, /M&lt;e&gt;thod/);
  assert.ok(!svg.includes('<e>'));
});

test('wraps text and has the 6M preset', () => {
  assert.deepEqual(wrap('Bore diameter oversize on part 4471', 20), ['Bore diameter', 'oversize on part', '4471']);
  assert.equal(PRESETS['6M'].length, 6);
});
