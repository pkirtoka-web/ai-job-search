---
name: job-application-assistant-codex
description: Codex orchestration adapter for the existing job application workflow.
---

# Job application assistant (Codex adapter)

Read `CLAUDE.md` and the relevant files in
`.claude/skills/job-application-assistant/` before acting. Those files are the
business logic and must not be duplicated here.

Map the existing Claude workflows as follows:

- `/apply`: fit evaluation -> CV and cover letter drafting -> independent review -> PDF/ATS verification.
- `/rank`: read `04-job-evaluation.md`, rank, and preserve the existing criteria.
- `/outcome`: update the existing application folder and `job_search_tracker.csv` only when requested.
- `/setup` and `/reset`: do not run without explicit user authorization.
- `/expand`, `/add-template`, `/add-portal`: follow the corresponding canonical Claude command text.

Use `.agents/skills/*/cli` for portal searches. Keep generated files in the
existing `cv/`, `cover_letters/`, and `documents/applications/` paths.

Before declaring a generated application READY, run
`tests/e2e/run_pdf_regression.ps1` against the generated CV and cover letter.
READY is valid only for exit code 0 plus `QUALITY_GATE_READY.txt=READY`; any
negative result blocks handoff. Do not perform more than three repair/retest
iterations in one run.
