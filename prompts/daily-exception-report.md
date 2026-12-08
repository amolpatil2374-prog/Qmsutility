Routine: daily exception report (Claude Code routine, runs after the daily-ops workflow)

1. Read content/reports/daily-report.md from the latest main.
2. If every check passed and nothing needs Amol, post one line: "All checks passed."
3. Otherwise list only failures and items needing Amol, each with the evidence (log link, URL).
4. Never restate projected numbers as actual. Never claim a fix you did not verify.
