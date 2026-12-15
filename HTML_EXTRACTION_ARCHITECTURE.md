# HTML Extraction Architecture

## Scope

The extraction layer must support local/manual imports for HH.ru and LinkedIn and authorized retrieval from employer career sites/ATS. It must use the existing Bun/TypeScript stack and preserve the current business logic and `seen_jobs.json` history format.

## Unified Vacancy Model

```ts
type UnifiedVacancy = {
  source: string
  sourceType: "manual" | "authorized-html" | "authorized-api"
  sourceId?: string
  canonicalUrl?: string
  title: string
  company: { name: string; url?: string }
  locations: Array<{ raw: string; city?: string; region?: string; country?: string }>
  description: string
  descriptionHtml?: string
  datePosted?: string
  validThrough?: string
  employmentType?: string[]
  remotePolicy?: "onsite" | "hybrid" | "remote" | "unknown"
  salary?: { min?: number; max?: number; currency?: string; period?: string; raw?: string }
  applyUrl?: string
  provenance: { input: string; retrievedAt?: string; method: string; selectors?: string[] }
  warnings: string[]
}
```

The model is an internal boundary. Existing history and scoring schemas remain unchanged until a separately approved compatibility migration.

## Pipeline

1. **HTML retrieval** — only local files, user-provided content, or an adapter with documented authorization. Record status, content type and source URL.
2. **Content extraction** — identify the main document and remove navigation, scripts, styles and repeated chrome.
3. **JSON-LD parsing** — inspect `script[type="application/ld+json"]`; accept `JobPosting`, arrays and `@graph`; map `baseSalary`, `jobLocation`, `hiringOrganization`, `datePosted`, `validThrough` and `description`.
4. **DOM parsing** — use Bun-compatible `node-html-parser` or equivalent already approved by the project.
5. **Selector fallback** — apply source-specific selectors and embedded-state parsers such as Jobindex `Stash`; every field records the selector/method used.
6. **Description cleaning** — decode entities, remove scripts/styles, preserve paragraph boundaries, collapse whitespace and retain raw HTML only as provenance.
7. **Field normalization** — normalize URLs, dates, employment types, remote policy, salary currency/period and locations while retaining raw values.
8. **Vacancy validation** — require title, company or explicit unknown, and a description or source URL; emit warnings rather than inventing facts.
9. **Deduplication** — compare canonical URL, `(source, sourceId)`, then normalized company/title/location/date. Do not silently overwrite a stronger record.
10. **Provenance storage** — keep source, timestamp, extraction method, selector, warnings and content hash in the adapter envelope; map only approved fields into existing workflow state.

## Adapters

```ts
interface VacancyAdapter {
  readonly id: string
  canHandle(input: AdapterInput): boolean
  extract(input: AdapterInput): Promise<AdapterResult>
}
```

### Manual Import Adapter

Inputs: user-entered URL as metadata only, pasted vacancy text, local HTML, or local PDF text. For HH.ru and LinkedIn, no automatic network retrieval is performed in this phase. A local PDF is converted to text by an existing local tool; the adapter never uploads it.

### Authorized HTML Scraper

Separate adapters may target Greenhouse, Lever, Ashby, Workday, SmartRecruiters, Recruitee and other employer career sites after source-specific permission/terms review. The retrieval policy must be explicit and reject unauthorized domains rather than falling back to stealth behavior.

## Error and safety policy

Use typed errors for unsupported source, retrieval failure, rate limit, parse failure, validation failure and compliance denial. Retry only transient 429/5xx responses where authorization permits. Never add proxy rotation, CAPTCHA bypass, cookie reuse, identity spoofing or authentication bypass.

## Rollout

Implement the model and shared utilities first, then fixture-only manual imports, then one authorized ATS adapter at a time. Keep the existing five CLIs and Claude Code skill unchanged. Add contract tests before connecting any new source.

