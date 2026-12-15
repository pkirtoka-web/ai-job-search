# Browser Automation Architecture

## Audit result

The existing five Bun/TypeScript portal CLIs remain unchanged. The existing workflow and `seen_jobs.json` remain the business/history boundary. The browser layer is isolated under `tools/browser-automation` and runs through Node.js 24 with Node's type stripping; Bun remains the runtime for existing CLIs and offline unit tests.

## Components

- `BrowserManager` launches Chromium persistent contexts in separate ignored directories for `hh` and `linkedin`.
- Contexts are headed by default and can be switched to headless through options.
- Playwright uses the configured browser executable; on this Windows host the validated fallback is the installed x86 Chrome/Chromium executable.
- Default navigation/action timeouts are bounded.
- Page responses map 429 to `RATE_LIMITED` and 401/403 to `ACCESS_DENIED`.
- `capture()` stores a PNG screenshot and HTML snapshot in a caller-provided diagnostic directory.
- Shared extraction helpers cover visible-text cleanup, URL canonicalization, JSON-LD, salary parsing, provenance and deduplication.
- Adapters cap each run at two pages, five cards and five detail pages.

Authentication is interactive and local. Passwords are never accepted by the adapter, and cookies from an external browser are never copied. CAPTCHA, access denial and rate limiting stop the source and do not trigger bypass attempts.

## State machine

`READY -> NAVIGATING -> EXTRACTING -> COMPLETED`; failures transition to `FAILED`, `CAPTCHA_DETECTED`, `ACCESS_DENIED` or `RATE_LIMITED`. `PAUSED_FOR_USER` is reserved for an explicit interactive authentication handoff.

## Compatibility

The layer does not alter Fit Score, profile data, application history, Claude Code instructions or existing CLI contracts. It returns the Unified Vacancy Model and can be connected to the existing workflow through an explicit import boundary.

