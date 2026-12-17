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

Keep interactive browser runs sequential. For LinkedIn Jobs, follow the three
passes and navigation limits in the geography section below; other sources
keep their existing limits. Persist every observed card. Follow the full
chat report contract in AGENTS.md: send all dailyChatPages in order; a ranked
top five or an artifact link alone does not satisfy the command.

The browser component runs through Node.js 24 using `node --experimental-strip-types`;
the existing portal CLIs and offline unit tests continue to use Bun. Run
`npm run browser:check`, `npm run browser:fixture-test`, and
`npm run browser:timeout-test` before any adapter smoke test.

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
