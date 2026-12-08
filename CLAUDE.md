# UtilityBox AI — rules for Claude

## What this repo is
Static site at https://qmstools.flow360.tech: free browser-only quality and Excel utilities,
plus paid Excel toolkits. Separate from the Flow360 marketing site (www.flow360.tech).

## Hard limits (ask Amol first)
- Never touch the Flow360 site repo, DNS, Cloudflare settings, payment credentials or prices.
- Never spend money or add paid services. No Anthropic API calls anywhere in the product.
- Never merge to `main` without all CI checks green.
- Never publish fabricated reviews, testimonials, sales numbers or compliance claims.
- Never reproduce ISO/ANSI standard tables or competitor text. Public-domain US Government standards
  (e.g. MIL-STD-105E, cited with its DTIC copy) may be transcribed; test every table against an independent copy.

## How work flows
1. Branch `feat/<slug>` or `content/<slug>`.
2. Build + `npm run check` locally (build, links, SEO tags, sitemap, quality gate).
3. Open a PR; preview URL comes from Cloudflare Pages.
4. Merge only when CI passes; verify the production URL and sitemap entry afterwards.

## Product rules
- Every calculator page shows its formula, a worked example and a cited source.
- Every formula has unit tests against a worked example from a public reference.
- Files are parsed in the browser (SheetJS / Papa Parse). No upload, no logging of contents.
- Payments: mark an order paid only after the server verifies the gateway signature.

## Data honesty
- Search volumes only from Search Console / Keyword Planner exports, labelled with date.
- Revenue = verified gateway records only. Always separate gross revenue, fees, refunds, net.
