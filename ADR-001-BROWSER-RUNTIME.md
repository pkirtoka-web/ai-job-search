# ADR-001: Node.js Runtime for Browser Automation

Status: Accepted

## Context

Playwright/Chromium could start as a process through Bun but failed while establishing the Playwright connection. The same browser test succeeded through Node.js 24. Existing portal CLIs and offline tests already work with Bun.

## Decision

Only `tools/browser-automation` uses Node.js 24. TypeScript is executed with Node's `--experimental-strip-types` support. Existing Bun CLIs, their dependencies and offline unit tests are not migrated.

## Commands

```text
npm.cmd run typecheck
npm.cmd run browser:check -- --headless
npm.cmd run browser:check
npm.cmd run browser:fixture-test
npm.cmd run browser:timeout-test
npm.cmd run browser:runtime-import-test
npm.cmd run browser:cli-init-test
npm.cmd run browser:hh
npm.cmd run browser:linkedin
```

The adapter commands are interactive and read-only. They use `BROWSER_QUERY` and optional `BROWSER_LOCATION`, persist separate local contexts, and cap retrieval at two pages, five cards and five details.

## Safeguards

- Node major version must be at least 24; otherwise startup fails fast.
- Chromium launch timeout is capped at 30 seconds.
- Navigation and action timeouts are bounded.
- Runners close contexts in `finally` blocks.
- Browser data and diagnostics are ignored by Git.
- CAPTCHA, access denial and rate limiting stop the source without retries or bypass.

## Consequences

Claude Code compatibility and the existing Bun workflow are preserved. The browser component has a separate Node.js 24 runtime contract and requires a locally installed compatible Chromium/Chrome executable.
