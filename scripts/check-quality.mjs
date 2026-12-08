// Mechanical part of .claude/rules/quality-gate.md. Judgement criteria are scored in the PR.
import { readFileSync } from 'node:fs';
import { htmlPages, fail } from './lib.mjs';
const errors = [];
for (const { file, urlPath } of htmlPages()) {
  const h = readFileSync(file, 'utf8');
  if (!h.includes('href="/privacy/"')) errors.push(`${urlPath}: no link to the privacy page`);
  if (h.includes('data-tool')) {
    for (const s of ['formula', 'example', 'sources']) {
      if (!h.includes(`data-section="${s}"`)) errors.push(`${urlPath}: tool page missing "${s}" section`);
    }
  }
  if (/lorem ipsum|TODO|\btestimonial/i.test(h)) errors.push(`${urlPath}: placeholder or testimonial text found`);
}
fail(errors, 'check:quality');
