# Flow360 Quality Blog

Static blog for **www.flow360.tech/blog/**. It sends readers to the free tools and consultation on
qmstools.flow360.tech and to the ZedISOQMS software (www.zedisoqms.com, app.zedisoqms.com).

- Posts: `posts/<slug>.html`, front matter then article HTML. Link shorthands: `tools:/path/`, `zed:/`,
  `app:/`, `post:<slug>`. The build adds UTM tags (`utm_source=flow360&utm_medium=blog&utm_campaign=<slug>`).
- Build: `npm run blog:build` (from the repo root) writes `blog/dist/blog/...`.
- Check: `npm run build && npm run blog:check` (titles, meta, H1, canonical, JSON-LD, links incl. links to
  qmstools pages, sitemap, legacy URL coverage). Tests: `node --test blog/tests/`.
- Deploy: Worker `flow360-blog` (see `wrangler.jsonc`). The `www.flow360.tech/blog/*` route stays off until
  Amol approves it and every legacy article slug is served. Sitemap: `/blog/sitemap.xml`, feed: `/blog/feed.xml`.
- Content rules: our own words, cited sources, no ISO text reproduced, examples labelled illustrative,
  no fabricated figures, product descriptions only as www.zedisoqms.com states them.
