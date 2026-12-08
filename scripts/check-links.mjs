import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { htmlPages, fail } from './lib.mjs';
const errors = [];
for (const { file, urlPath } of htmlPages()) {
  const h = readFileSync(file, 'utf8');
  for (const m of h.matchAll(/(?:href|src)="(\/[^"#?]*)/g)) {
    const p = m[1];
    const target = p.endsWith('/') ? join('dist', p, 'index.html') : join('dist', p);
    if (!existsSync(target)) errors.push(`${urlPath}: broken internal link ${p}`);
  }
  for (const m of h.matchAll(/from '(\.{0,2}\/[^']+)'/g)) {
    if (m[1].startsWith('/') && !existsSync(join('dist', m[1]))) errors.push(`${urlPath}: missing module ${m[1]}`);
  }
}
fail(errors, 'check:links');
