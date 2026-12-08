import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
export function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
export function htmlPages(dist = 'dist') {
  return walk(dist).filter((f) => f.endsWith('.html')).map((file) => {
    const rel = file.slice(dist.length).replace(/\\/g, '/');
    const urlPath = rel.replace(/index\.html$/, '');
    return { file, urlPath };
  });
}
export function fail(errors, label) {
  if (errors.length) {
    console.error(`${label}: ${errors.length} problem(s)`);
    for (const e of errors) console.error(' - ' + e);
    process.exit(1);
  }
  console.log(`${label}: OK`);
}
