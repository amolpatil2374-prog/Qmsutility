# QMS Tools (Qmsutility)

Free, browser-only quality engineering calculators for https://qmstools.flow360.tech.
Separate from the Flow360 marketing site; nothing here touches www.flow360.tech.

## Tools
- `/oee-calculator/` — availability, performance, quality, OEE and loss breakdown
- `/cpk-calculator/` — Cp, Cpk, Pp, Ppk from raw measurements, with histogram
- `/ppm-sigma-calculator/` — rejection PPM, DPU, DPMO, first pass yield, sigma level
- `/8d-report-builder/` — D0–D8 form with local draft saving, Excel (.xlsx) and PDF output
- `/excel-compare/` — compare two .xlsx/CSV files by key column, or find duplicate rows

## QMS Tools Pro (free during launch)
- `/pricing/`, `/pro/` (pass + branding, noindex), `/refund-policy/`
- `/attribute-agreement-analysis/` and `/control-plan-builder/` are Pro tools
- `src/lib/pro.js`: plan catalogue (approved prices), pass verification (ECDSA P-256), branding storage.
  `LAUNCH_FREE` / `PAYMENTS_LIVE` switch the paywall and checkout.
- `src/lib/pro-boot.js` (loaded on every page) applies branding to Excel (`setBrand` in xlsx.js) and the print header.
- `worker/payments.js`: Razorpay order / verify / webhook / recover endpoints for the Worker.
  Not deployed yet; needs secrets RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET,
  PASS_PRIVATE_KEY and a KV binding ORDERS. Keys: `node scripts/make-pass-keys.mjs`.

`src/lib/xlsx.js` is a small built-in .xlsx reader/writer (no third-party library), so files
are parsed in the browser. Reading .xlsx needs `DecompressionStream` (current Chrome, Edge, Firefox, Safari 16.4+).

## Develop
```
npm run check     # build + formula tests + SEO, link, sitemap and quality checks
npm run serve     # preview dist/ locally
```
No runtime dependencies. Formulas live in `src/lib/` and are shared by the pages and the tests.

## Deploy (Cloudflare Pages, free plan)
- Framework preset: None
- Build command: `npm run build`
- Output directory: `dist`
- Production branch: `main` (pull requests get preview URLs)
- Custom domain: `qmstools.flow360.tech`

## Layout
- `src/pages/` page HTML (header/footer injected at build from `src/partials.mjs`)
- `src/lib/` calculation modules · `tests/` unit tests against published worked examples
- `scripts/` build and check scripts · `public/` static assets
- `.claude/rules/`, `CLAUDE.md`, `prompts/` operating rules and routine prompts
- `content/reports/` operating reports
