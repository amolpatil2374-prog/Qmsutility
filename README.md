# QMS Tools (Qmsutility)

Free, browser-only quality engineering calculators for https://qmstools.flow360.tech.
Separate from the Flow360 marketing site; nothing here touches www.flow360.tech.

## Tools
- `/oee-calculator/` — availability, performance, quality, OEE and loss breakdown
- `/cpk-calculator/` — Cp, Cpk, Pp, Ppk from raw measurements, with histogram

## Develop
```
npm run check     # build + formula tests + SEO, link, sitemap and quality checks
npm run serve     # preview dist/ locally
```
No runtime dependencies. Formulas live in `src/lib/` and are shared by the pages and the tests.

## Deploy (Cloudflare Workers Builds, free plan)
- Config: `wrangler.jsonc` (static assets from `dist`, 404.html for missing pages)
- Build command: `npm run build`
- Deploy command: `npx wrangler deploy`
- Production branch: `main`
- Custom domain: `qmstools.flow360.tech`

## Layout
- `src/pages/` page HTML (header/footer injected at build from `src/partials.mjs`)
- `src/lib/` calculation modules · `tests/` unit tests against published worked examples
- `scripts/` build and check scripts · `public/` static assets
- `.claude/rules/`, `CLAUDE.md`, `prompts/` operating rules and routine prompts
- `content/reports/` operating reports
