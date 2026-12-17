# Codex operating instructions

This repository is an AI Job Search workspace. `CLAUDE.md` and the files under
`.claude/skills/job-application-assistant/` remain the single source of truth
for candidate data, evaluation criteria, document formats, and quality checks.
Do not duplicate or rewrite that business logic here.

## Runtime mapping

- Claude commands in `.claude/commands/` are the canonical workflow definitions.
- Codex skills in `.agents/skills/*-codex/` are thin orchestration adapters.
- Portal CLIs under `.agents/skills/*/cli/` are reused unchanged through Bun.
- `.claude/`, its settings, commands, and original skills must remain intact.
- Personal data is local-only. Never transmit it or submit applications without
  explicit user confirmation.

## Workflow contract

Preserve the existing order: evaluate fit first, then draft documents, then
run independent review and the complete verification checklist. Keep existing
paths, filenames, CSV/JSON schemas, LaTeX templates, and application history.
Use isolated temporary directories for tests. Do not run setup/reset or mutate
candidate profile data unless the user explicitly requests it.

## Codex tool substitutions

Use Codex file and shell tools for Read/Write/Edit/Glob/Grep/Bash semantics,
Codex web tools for WebSearch/WebFetch semantics, and Codex sub-agents for
Task/agent semantics. Pass relevant source text inline when delegating review.
Report PASS/PARTIAL/FAIL/NOT TESTED and identify any generated artifacts.

## Interactive scrape execution

- A user-entered `scrape` command in Codex must use the existing command-router
  semantics while retrieving browser data through the connected Chrome
  DevTools MCP session directly.
- Do not start Playwright, headless Chromium, persistent profiles, or hidden
  fallback navigation for interactive scrape. Standalone CLI execution is a
  separate mode and must be labeled as such.
- Use dedicated MCP tabs, preserve MCP tool evidence, pass normalized records
  to the local TypeScript pipeline, and report `MCP_UNAVAILABLE` or
  `SOURCE_UNAVAILABLE` explicitly when blocked.
- Default interactive scrape selects HH, LinkedIn Jobs, LinkedIn Posts, and
  LinkedIn Feed. Source-specific commands narrow this only when explicitly
  requested.

Persist each observed results page immediately. Search-page and detail
budgets limit navigation, while storage includes every visible card. Use
`node --experimental-strip-types tools/browser-automation/src/vacancy-cli.ts checkpoint --input <page.json> --run-id <runId>`
for connected-session MCP collection. Use one runId for all pages and
details of a search. The local JSON envelope accepts records, leads, query,
observedAt, and source errors. Add --finish on the final page or a partial
failure to publish the database report. Keep unresolved cards and original
evidence. For daily vacancy lists and recommendations use the report's
`dailyList`. Include only roles whose title or duties establish an IT
function, in any industry. An IT employer, software tool usage or an
ambiguous CTO or director title alone is insufficient. Keep uncertain
roles out of the list until their IT remit is confirmed. Use `records`
when the user explicitly requests the full discovery audit.

## Report every IT vacancy in chat

On completion of an interactive scrape, read the finalized run JSON, then
send every `dailyChatPages` block, in order, in the user-visible chat
(or read and paste every section of the matching `<runId>-it.md`).
Do not stop after the scored items or send a link instead of the list.
Preserve continuous numbering, vacancy URLs, discovery and application
status, and unscored/pending items. The total number of visible vacancy
rows must equal `dailyList.length`; check that before finishing.
The full HTML/JSON report and any highlights are supplementary.

### LinkedIn Jobs geography

Default Jobs passes, in order: **United Arab Emirates**, **Worldwide**, then
**Serbia**. Run all three independently in sequential MCP tabs, not as one
combined location and not with the previous browser location. Use the
`linkedInJobsUrl` builder in `tools/browser-automation/src/linkedin-geography.ts`
for the first page and pagination. Apply the existing 14-day window.
The page cap is two per geography; the LinkedIn Jobs detail budget remains
five total. HH, LinkedIn Posts and Feed do not inherit these filters.

Report `coverage.LINKEDIN_JOBS.locations` as separate slices with status and
observed counts, plus the source's deduplicated total. The same vacancy
discovered in multiple slices is one database vacancy with evidence for each
search. Do not sum the geography counts into a unique total. A mismatched
location, a block or empty DOM is not zero vacancies; only an explicit empty
results state for the confirmed geography can be counted as zero. Worldwide
describes where the search runs, not remote eligibility or sponsorship.

Use `scrape linkedin --linkedin-location Serbia CTO` for a single explicit pass.
This flag is repeatable. Defaults may also be replaced by input-file
`linkedinLocations` or LinkedIn-only `LINKEDIN_JOB_LOCATIONS` (comma-separated).
