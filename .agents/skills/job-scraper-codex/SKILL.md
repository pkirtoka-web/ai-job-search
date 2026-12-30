---
name: job-scraper-codex
description: Codex adapter for the existing job scraper and portal search CLIs.
---

Read `.claude/skills/job-scraper/SKILL.md` and `search-queries.md` first.
Reuse the five existing Bun CLIs under `.agents/skills/` without changing their
dependencies. Preserve `job_scraper/seen_jobs.json` and its schema. Use web
tools only for the source retrieval explicitly required by the canonical skill;
never submit applications.

For interactive Codex `scrape`, browser retrieval must use the existing Chrome
DevTools MCP session (`list_pages`, `new_page`, `navigate_page`,
`take_snapshot`, `click`, `evaluate_script`) in dedicated tabs. Do not start
Playwright, headless Chromium, persistent profiles, guest endpoints, copied
cookies, proxies, CAPTCHA bypass, or stealth identity spoofing. If MCP is
unavailable, return `MCP_UNAVAILABLE`; if a source cannot be opened, return
`SOURCE_UNAVAILABLE` and continue with other sources. Pass MCP-collected records
into the existing local TypeScript pipeline. The standalone browser CLI remains
separate and must never be described as Chrome MCP integration.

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
The Codex host adapter is tools/browser-automation/connected-host.js.
Run node --experimental-strip-types tools/browser-automation/src/command-router.ts scrape
in the workspace root with a dedicated PTY and SCRAPE_CONNECTED=1 in that
process. Use the host adapter for each batch until exit. Never start a second
router while the first owns a page. The router calls saveFeedBatch directly,
the same checkpoint implementation as vacancy-cli.ts.
One source at a time, one listing plus one detail at most. Open tagged blank
pages, register their IDs before navigation, close details in finally and
verify every closure via list_pages. Halt on CLEANUP_UNVERIFIED. Never close
unowned pages. Store only page IDs from the pre-existing inventory.
Inspect job controls and pagination. A homepage or unsupported DOM cannot
prove zero results. Save all cards before selecting details. Validate the
run with node --experimental-strip-types tools/browser-automation/src/verify-scrape.ts <runId>.

Keep interactive browser runs sequential. For LinkedIn Jobs, follow the three
passes and navigation limits in the geography section below; other sources
keep their existing limits. Persist every observed card. Follow the full
chat report contract in AGENTS.md: send all dailyChatPages in order; a ranked
top five or an artifact link alone does not satisfy the command.

The browser component runs through Node.js 24 using `node --experimental-strip-types`;
the existing portal CLIs and offline unit tests continue to use Bun. Run
`npm run browser:check`, `npm run browser:fixture-test`, and
`npm run browser:timeout-test` before any adapter smoke test.

### LinkedIn Feed in the connected session

Use `node --experimental-strip-types tools/browser-automation/src/vacancy-cli.ts`
from the workspace root for the following local operations. They never launch
a browser. Use the existing Chrome DevTools MCP tools for the browser steps.

1. Run `feed-plan` and start with its `url` and step 0. The plan also lists
   activity pages from the optional, Git-ignored
   `job_scraper/linkedin-feed-authors.local.json` array of LinkedIn profile
   URLs. Do not add profiles automatically from the feed.
2. For each step 0, open the indicated URL in a new dedicated tab. Pass the
   function printed by `feed-script` to MCP `evaluate_script`. For subsequent
   steps on that URL, use `feed-script --scroll` in the same tab. Cache both
   function strings during the run. Each call handles one rendered batch.
3. Save each MCP result immediately in a local JSON envelope with
   `feed: {url, step, result}` using the requested URL, numeric step and raw
   MCP response or decoded result. For a failed call use `feed: {url, step, error}`.
   Run `checkpoint --input <page.json> --run-id <runId>` before advancing.
   Use the same run ID for Jobs and all Feed batches. Pass any input-file
   `maxFeedScrolls` override in the first Feed envelope's `config`.
4. Use the returned `next.url` and `next.step` until `next` is null. Finish the
   search with `--finish` and cumulative source errors. Never replace Feed
   coverage with the last page's count. Read `coverage.LINKEDIN_FEED.passes`
   and review hiring signals separately from `dailyChatPages`.

Check the actual post body, including Russian vacancy wording and Cyrillic
СТО. Verify the publisher against the original post when possible. A person
who liked or commented is not necessarily the author. Preserve hyphenated
names. If a relevant card lacks a permalink, check the visible post menu
for a public link (including the activity link in the embed preview).
Leave missing links unresolved and never publish, message, or apply.

### LinkedIn Jobs geography

Default Jobs passes, in order: **United Arab Emirates**, **Worldwide**, then
**Serbia**. Run all three independently in sequential MCP tabs, not as one
combined location and not with the previous browser location. Use the
`linkedInJobsUrl` builder in `tools/browser-automation/src/linkedin-geography.ts`
for the first page and pagination. Apply the existing 14-day window.
The page cap is two per geography; the LinkedIn Jobs detail batch size defaults to five. HH, LinkedIn Posts and Feed do not inherit these filters.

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
