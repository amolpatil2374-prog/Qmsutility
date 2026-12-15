// Copies the built blog (blog/dist/blog) into the qmstools build (dist/blog) just before `wrangler deploy`,
// so the qmsutility Worker can serve it on www.flow360.tech/blog/. Run after `npm run build` and `npm run blog:build`.
import { cpSync, existsSync, rmSync } from 'node:fs';
if (!existsSync('dist/index.html')) { console.error('merge: run `npm run build` first'); process.exit(1); }
if (!existsSync('blog/dist/blog/index.html')) { console.error('merge: run `npm run blog:build` first'); process.exit(1); }
rmSync('dist/blog', { recursive: true, force: true });
cpSync('blog/dist/blog', 'dist/blog', { recursive: true });
console.log('merge: blog copied into dist/blog/');
