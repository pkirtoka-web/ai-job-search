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
Default `scrape` and `scrape Source.txt` resolve job_scraper/Source.txt
relative to command-router.ts's repository root. Read UTF-8, record the
SHA-256 and execute every eligible registry portal plus HH, LinkedIn Jobs,
Posts and Feed. A file error is SOURCE_FILE_ERROR with path and cause.
An explicit path replaces the registry. Only source-specific commands
such as `scrape hh.ru` or `scrape linkedin` bypass it. Use `scrape continue`
to resume the unfinished checkpoint. Never reuse a previous report as evidence.

Use the router and BrowserTabManager for interactive work. With a connected
host set SCRAPE_CONNECTED=1 for the command process and relay only the
requested MCP methods through the existing Chrome DevTools tools. The
line protocol is documented in tools/browser-automation/src/connected.ts.
One source at a time, one listing plus one detail at most. Open tagged blank
pages, register their IDs before navigation, close details in finally and
verify every closure via list_pages. Halt on CLEANUP_UNVERIFIED. Never close
unowned pages. Store only page IDs from the pre-existing inventory.
Inspect job controls and pagination. A homepage or unsupported DOM cannot
prove zero results. Save all cards before selecting details. Validate the
run with node --experimental-strip-types tools/browser-automation/src/verify-scrape.ts <runId>.

Persist each observed results page immediately. Search-page budgets limit navigation, while storage includes every visible card. Use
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

### LinkedIn Feed

Resolve `scrape linkedin jobs and feed` to Jobs and Feed, keeping the default
job query. `scrape linkedin feed` selects only Feed. For interactive Feed use
the shared algorithm in `tools/browser-automation/src/linkedin-feed.ts` through
the direct MCP checkpoint loop in `.agents/skills/job-scraper-codex/SKILL.md`.
Read the initial batch, scroll up to 50 screens and check the configured
authors' recent publications in separate MCP tabs. Continue while the
checkpoint returns `next`, even when the current view repeats earlier posts.
Report the stop reason, partial coverage and distinct publication count.

Review the saved `leads` with `hiringSignal` first, then check the other
publications for relevant hiring text. Include relevant unverified hiring
posts separately in chat with the author, role and observed permalink or
an explicitly labelled author link. Preserve the numbered Jobs list and
keep publications out of its vacancy count.

### LinkedIn Jobs geography

Default Jobs passes, in order: **United Arab Emirates**, **Worldwide**, then
**Serbia**. Run all three independently in sequential MCP tabs, not as one
combined location and not with the previous browser location. Use the
`linkedInJobsUrl` builder in `tools/browser-automation/src/linkedin-geography.ts`
for the first page and pagination. Apply the existing 14-day window.
The page cap is two per geography; the LinkedIn Jobs detail batch size defaults
to five. HH, LinkedIn Posts and Feed do not inherit these filters.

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

### Full vacancy registry

For full search results use every allChatPages block in order, ten records
per page. Keep dailyChatPages for IT-only summaries. Publications stay separate.
List UNKNOWN under NEEDS_REVIEW and keep active shortlist eligibility unchanged.
Use the report sections and identify unverified URLs explicitly. Only link the
catalog as a catalog when directUrlStatus is DIRECT_URL_UNAVAILABLE.
A positive maxDetails is a batch size across all portals. Drain the relevant
queue sequentially and report failures. Preserve the two-tab ownership rules.
The local vacancy-cli.ts viewer command refreshes job_scraper/vacancies.html.
