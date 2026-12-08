# Content quality gate (score /100, publish at >= 90)

| Criterion | Points |
|---|---|
| Originality and usefulness | 25 |
| Accuracy and evidence (sources cited) | 25 |
| Search intent match | 15 |
| Practical worked examples | 15 |
| On-page SEO (title, meta, H1, schema) | 10 |
| Internal linking | 5 |
| Commercial accuracy (prices, claims) | 5 |

Automatic rejection, whatever the score:
broken tool, fabricated claim, duplicate content, broken internal link, missing canonical,
wrong price, misleading product description, missing privacy disclosure, failed build.

Mechanical parts (canonical, links, title length, meta, sitemap, build) are checked by
`scripts/check-*.mjs` in CI. Judgement parts are scored by Claude in the PR description,
with one line of evidence per criterion.
