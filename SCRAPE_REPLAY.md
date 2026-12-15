# Scrape: replay and date filters

Run from the checkout root with Node 24+. An MCP capture is private input: do not commit it or the output database.

```powershell
npm --prefix tools/browser-automation run scrape -- --replay-snapshot C:/private/capture.json --root C:/private/scrape-replay --run-id dec14 --published 7d --timezone Europe/Moscow
```

Replay runs through the real scrape entry point with no browser or network. Use a separate temporary workspace to protect production history and reports. Repeating the same run ID is idempotent. A new run ID checks against the database at the beginning of that run. A known vacancy from that baseline is OLD; unresolved identity is UNKNOWN. The capture's PARTIAL status is not converted to success by a successful replay.

The full JSON and Markdown audit are unchanged in scope. The filtered view is written under `job_scraper/runs/<run-id>.view.json`. Live terminal scrape supports the same filters:

- `--published`, `--first-seen`, `--last-seen`: `today`, `yesterday`, `7d`, `14d`, `30d`, `unknown`, or `YYYY-MM-DD..YYYY-MM-DD` (inclusive).
- `--novelty new|old|unknown` combines with date filters; `--timezone` selects the reporting timezone.
- Relative publication labels remain raw evidence; their estimated dates are marked approximate and are never written to `datePosted`. Capture observation date is the default filter anchor for replay.
- The full audit includes excluded and unenriched cards. A source failure is reported separately; it is not evidence of zero matches.

Tests with the private capture supplied:

```powershell
$env:SCRAPE_REGRESSION_CAPTURE = 'C:/private/capture.json'
node --experimental-strip-types --test tools/browser-automation/tests/vacancy-store.node.test.ts tools/browser-automation/tests/snapshot-replay.node.test.ts
```
