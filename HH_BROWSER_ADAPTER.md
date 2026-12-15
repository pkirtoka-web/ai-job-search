# HH.ru Browser Adapter

`HhBrowserAdapter` uses rendered Chromium pages, visible DOM selectors and detail navigation. It does not use HH guest endpoints or internal APIs as a primary mechanism.

## Flow

1. Open `/search/vacancy` with encoded query, optional location and page number.
2. Check rendered text for CAPTCHA, access denial and rate-limit indicators.
3. Read visible vacancy links from the search cards.
4. Open each detail page sequentially.
5. Prefer visible `JobPosting` JSON-LD when present, then `h1`/company/description DOM fallbacks.
6. Normalize salary, location, date, employment type and provenance.
7. Deduplicate before returning.

The default safety limits are two pages, five cards and five details. No applications or messages are sent. Selector changes must be handled by fixture tests before a smoke test.

