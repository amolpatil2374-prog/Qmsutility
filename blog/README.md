# Flow360 Quality Blog

Static blog for **www.flow360.tech/blog/**. It sends readers to the free tools and consultation on
qmstools.flow360.tech and to the ZedISOQMS software (www.zedisoqms.com, app.zedisoqms.com).

- Posts: `posts/<slug>.html`, front matter then article HTML. Link shorthands: `tools:/path/`, `zed:/`,
  `app:/`, `post:<slug>`. The build adds UTM tags (`utm_source=flow360&utm_medium=blog&utm_campaign=<slug>`).
- Build: `npm run blog:build` (from the repo root) writes `blog/dist/blog/...`.
- Check: `npm run build && npm run blog:check` (titles, meta, H1, canonical, JSON-LD, links incl. links to
  qmstools pages, sitemap, legacy URL coverage). Tests: `node --test blog/tests/`.
- Deploy: served by the existing `qmsutility` Worker on the routes `www.flow360.tech/blog` and `/blog/*`
  (root `wrangler.jsonc`). `wrangler deploy` runs `npm run blog:build && node blog/scripts/merge.mjs` first,
  which copies the blog into `dist/blog/`. Other hosts redirect /blog/ to www.flow360.tech. The rest of
  www.flow360.tech stays on the main site worker. Sitemap: `/blog/sitemap.xml`, feed: `/blog/feed.xml`.
- No personal author names on articles (Amol, 2026-12-15); articles are published as Flow360.
- Every slug in `LEGACY_SLUGS` (the old flow360.tech blog URLs) must keep a post; the check fails otherwise.
- Content rules: our own words, cited sources, no ISO text reproduced, examples labelled illustrative,
  no fabricated figures, product descriptions only as www.zedisoqms.com states them.
