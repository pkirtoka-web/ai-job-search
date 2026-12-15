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

Keep interactive browser runs sequential and bounded to two result pages and
five detail pages per source. Persist every observed card. Follow the full
chat report contract in AGENTS.md: send all dailyChatPages in order; a ranked
top five or an artifact link alone does not satisfy the command.

The browser component runs through Node.js 24 using `node --experimental-strip-types`;
the existing portal CLIs and offline unit tests continue to use Bun. Run
`npm run browser:check`, `npm run browser:fixture-test`, and
`npm run browser:timeout-test` before any adapter smoke test.
