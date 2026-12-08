Routine: one SEO asset per week

1. Pick the top unmet query from the weekly review (or the 90-day plan if no data yet).
2. Check the repo for an existing page on that query; extend it if one exists.
3. Draft on branch content/<slug>: real worked example using the live tool, cited sources,
   links to the tool and its toolkit.
4. Score against .claude/rules/quality-gate.md in the PR description. Below 90 or any rejection
   condition → do not merge; fix or drop.
5. Merge only with CI green; then verify the URL returns 200 and appears in the sitemap.
