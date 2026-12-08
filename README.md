# UtilityBox AI — repository starter kit (DRAFT, NOT YET TESTED)

Drafted 2026-12-08 for a new private repository `Qmsutility`. Nothing here has been run,
committed or deployed. Do not treat any workflow as "configured" until it has passed on GitHub.

Layout:
- `CLAUDE.md` — standing rules for Claude Code sessions in this repo
- `.claude/rules/` — quality gate, SEO and safety rules
- `.github/workflows/ci.yml` — checks on every pull request
- `.github/workflows/daily-ops.yml` — daily uptime / sitemap / Search Console sync
- `prompts/` — prompts for Claude Code routines (daily exception report, weekly review, content pipeline)
- `content/reports/daily-report.md` — report template the daily job fills in
- `scripts/` — placeholders for the check scripts the workflows call (to be written in phase 1)

Hosting: Cloudflare Pages project `qmsutility`, custom domain qmstools.flow360.tech.
All tools run in the browser; no customer file is uploaded.
