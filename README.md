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
  `PRO_FREE` switches the paywall ('until-live': free until /api/pay/config reports live Razorpay payments); checkout opens only when the Worker's /api/pay/config says payments are live.
- `src/lib/pro-boot.js` (loaded on every page) applies branding to Excel (`setBrand` in xlsx.js) and the print header.
- `worker/payments.js`: Razorpay order / verify / webhook / recover endpoints for the Worker.
  Open only when PAYMENTS_LIVE is "1" AND secrets RAZORPAY_KEY_ID (rzp_test_ or rzp_live_), RAZORPAY_KEY_SECRET,
  RAZORPAY_WEBHOOK_SECRET and PASS_PRIVATE_KEY exist AND the private key matches PASS_PUBLIC_KEY in src/lib/pro.js
  (`paymentsReady()`); otherwise every route but /api/pay/config answers 503. Orders are kept in D1 (or a KV binding
  ORDERS). Keys: `node scripts/make-pass-keys.mjs`. Switch-on steps: content/payments-setup.md.
- Browser tests: `npm run build && npm run test:e2e` (Playwright, Chromium). They run the real Worker code against
  dist/ with a fake Razorpay in test mode: OEE and Cp/Cpk journeys, checkout, mobile width and form labels on every page.

`src/lib/xlsx.js` is a small built-in .xlsx reader/writer (no third-party library), so files
are parsed in the browser. Reading .xlsx needs `DecompressionStream` (current Chrome, Edge, Firefox, Safari 16.4+).

## Accounts, sync and the encrypted file vault (optional for visitors)
- Google sign-in (OIDC code flow + PKCE) in `worker/auth.js`; account API in `worker/account.js`; entry `worker/index.js`; config `wrangler.jsonc`.
- D1 database `qmstools` (binding `DB`), schema in `migrations/`. R2 bucket `qmstools-files` (binding `FILES`, optional).
- `src/lib/sync.js` lists the synced browser-storage keys and merge rules; `src/lib/account.js` runs sync in the browser.
- `src/lib/vault.js` encrypts Pro files in the browser (PBKDF2-SHA256 600k + AES-256-GCM); the server never sees keys.
- `/account/` page, `/privacy/`, `/terms/`, `/confidentiality/`. Setup steps: `content/accounts-setup.md`.
- Tests run the worker against Node's built-in SQLite as D1 (needs Node 22.13+).

## Develop
```
npm run check     # build + formula tests + SEO, link, sitemap and quality checks
npm run serve     # preview dist/ locally
```
No runtime dependencies. Formulas live in `src/lib/` and are shared by the pages and the tests.

## Deploy (Cloudflare Workers Builds, free plan)
- Worker `qmsutility`, settings in `wrangler.jsonc` (static assets from `dist`, `/api/*` to the Worker)
- Build command: `npm run build`; deploy command: `npx wrangler deploy`
- Production branch: `main`; custom domain `qmstools.flow360.tech`

## Layout
- `src/pages/` page HTML (header/footer injected at build from `src/partials.mjs`)
- `src/lib/` calculation modules · `tests/` unit tests against published worked examples
- `scripts/` build and check scripts · `public/` static assets
- `.claude/rules/`, `CLAUDE.md`, `prompts/` operating rules and routine prompts
- `content/reports/` operating reports
