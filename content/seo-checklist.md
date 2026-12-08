# SEO checklist for a new page

The build (`src/seo.mjs`) adds og:url, og:image, Twitter card, favicon, BreadcrumbList,
FAQPage (guides), sitemap lastmod and the llms.txt entry. Each new page still needs:

1. `<title>` of 60 characters or fewer, starting with the query people type (e.g. "Gauge R&R Calculator: ...").
   Description of 155 characters or fewer that says what you get. One `<h1>`.
2. Canonical `https://qmstools.flow360.tech/<slug>/`, plus `og:title`, `og:description`, `og:type`
   (`website` for tools, `article` for guides).
3. JSON-LD: tools keep the `WebApplication` block (name, url, offers price 0); guides keep `Article`
   (headline, datePublished). The build adds the rest. Never add ratings or reviews.
4. Guide FAQ: `<h2 id="faq">`, then `<h3>` question + `<p>` answer pairs. Only real questions.
5. Links: tool sidebar "Read the guide" + "Related tools" (3-4 tools); guide links back to its tool
   in the first screen and in the closing section; add the page to the home grid, footer and /guides/ hub.
6. Headings in order (no `<h3>` before the first `<h2>`; use `<h2 class="sr-only">` if needed).
   Links inside text are underlined by CSS in `.prose`; keep text contrast at 4.5:1 or better.
7. Social card: `npm run og` (needs Playwright, not run in CI), commit `public/og/<slug>.jpg`.
   Without it the page falls back to `/og/default.jpg`.
8. Pages with no search value (personal workspace, utilities) get `<meta name="robots" content="noindex, follow">`;
   they then drop out of the sitemap and llms.txt automatically.
9. `npm run check` must pass; check:seo now also checks og tags and JSON-LD.
