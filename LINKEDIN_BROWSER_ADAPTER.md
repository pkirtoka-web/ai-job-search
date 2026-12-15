# LinkedIn Browser Adapter

`LinkedInBrowserAdapter` uses the normal rendered jobs search page and job-detail navigation. Guest endpoints and undocumented internal APIs are not used as the primary path.

## Flow

1. Open the rendered jobs search page with query, location and pagination.
2. Check the visible page for CAPTCHA, access denial and rate-limit signals.
3. Read visible job links from rendered cards.
4. Visit detail pages sequentially and extract title, company, location, description, salary when visible, seniority and employment type through JSON-LD/DOM fallback.
5. Normalize and deduplicate with field-level provenance.

The adapter is read-only: it never opens application submission, messaging or connection actions. Authentication is performed manually by the user in the dedicated persistent context.

