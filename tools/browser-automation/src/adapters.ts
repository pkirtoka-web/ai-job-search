import type { Page } from "playwright"
import { BrowserManager, BrowserAutomationError } from "./browser-manager.ts"
import { canonicalizeUrl, canonicalizeVacancyUrl, classifyRole, cleanText, deduplicate, enrichSemantics, htmlToText, jsonLd, makeProvenance, parseSalary, vacancyIdFromUrl } from "./extraction.ts"
import type { BrowserSource, SearchObservability, SearchRequest, UnifiedVacancy } from "./model.ts"
import { checkLinkedInLocation, LINKEDIN_LOCATION_EXPRESSION, linkedInJobsUrl, resolveLinkedInLocations } from "./linkedin-geography.ts"
import { checkVacancyAvailability } from "./availability.ts"

type AdapterOptions = { manager: BrowserManager; diagnosticsDir?: string }

abstract class BrowserJobAdapter {
  abstract readonly source: BrowserSource
  lastObservability?: SearchObservability
  protected readonly options: AdapterOptions
  constructor(options: AdapterOptions) { this.options = options }
  protected async guard(page: Page): Promise<void> {
    const text = (await page.locator("body").innerText().catch(() => "")).toLowerCase()
    if (/captcha|i am not a robot|robot check/.test(text)) throw new BrowserAutomationError("CAPTCHA_DETECTED", "Captcha detected; stopping source")
    if (/access denied|forbidden|unusual activity/.test(text)) throw new BrowserAutomationError("ACCESS_DENIED", "Access denied or unusual activity detected")
    if (/too many requests|rate limit/.test(text)) throw new BrowserAutomationError("RATE_LIMITED", "Rate limit detected")
  }
  protected async detail(page: Page, url: string): Promise<UnifiedVacancy> {
    this.options.manager.state = "EXTRACTING"
    await page.goto(url, { waitUntil: "domcontentloaded" })
    await this.guard(page)
    const availability = await checkVacancyAvailability(page, this.source, url)
    const ld = await jsonLd(page)
    const posting = ld.find((x: any) => x?.['@type'] === "JobPosting") as any
    const title = cleanText(posting?.title || await page.locator("h1").first().innerText().catch(() => ""))
    const company = cleanText(posting?.hiringOrganization?.name || await page.locator('[data-qa*="company"], [class*="company"]').first().innerText().catch(() => ""))
    const descriptionHtml = posting?.description || await page.locator('[data-qa*="description"], [class*="description"]').first().innerHTML().catch(() => "")
    const description = htmlToText(descriptionHtml)
    const salaryRaw = posting?.baseSalary?.value?.min ? `${posting.baseSalary.value.min}-${posting.baseSalary.value.max ?? posting.baseSalary.value.min} ${posting.baseSalary.currency ?? ""}` : ""
    const identity = canonicalizeVacancyUrl(this.source, page.url())
    const semantic = enrichSemantics(description, descriptionHtml, this.source, url)
    return { source: this.source, sourceId: identity.sourceId ?? vacancyIdFromUrl(url), vacancyKey: identity.vacancyKey, originalUrl: url, resolvedUrl: page.url(), canonicalUrl: identity.canonicalUrl || canonicalizeUrl(page.url()), title, company: { name: company }, locations: [cleanText(posting?.jobLocation?.address?.addressLocality || "")].filter(Boolean), descriptionHtml, descriptionText: description, description, salary: salaryRaw ? parseSalary(salaryRaw) : undefined, remotePolicy: semantic.remotePolicy, seniority: semantic.seniority, function: semantic.function, industry: semantic.industry, managementSkills: semantic.managementSkills, languages: semantic.languages, experience: semantic.experience, skills: semantic.skills, relevance: classifyRole(title), ...availability, provenance: { title: makeProvenance(this.source, url, posting?.title ? "json-ld" : "dom", posting?.title ? undefined : "h1"), description: makeProvenance(this.source, url, posting?.description ? "json-ld" : "dom", posting?.description ? undefined : description.slice(0, 240)), semantic: semantic.provenance.semantic }, warnings: [...(posting ? [] : ["JSON-LD JobPosting not found"]), ...semantic.warnings] }
  }
}

export class HhBrowserAdapter extends BrowserJobAdapter {
  readonly source = "hh" as const
  async search(request: SearchRequest): Promise<UnifiedVacancy[]> {
    const started = Date.now(); let pagesVisited = 0, cardsFound = 0, sponsoredExcluded = 0, duplicatesExcluded = 0, irrelevantExcluded = 0, detailsVisited = 0
    const page = await this.options.manager.newPage(this.source)
    const results: UnifiedVacancy[] = []
    const pages = request.maxSearchPages ?? request.maxPages ?? 2, details = request.maxDetails ?? 5
    for (let p = 0; p < pages; p++) {
      const url = `https://hh.ru/search/vacancy?text=${encodeURIComponent(request.query)}${request.location ? `&area=${encodeURIComponent(request.location)}` : ""}&page=${p}`
      this.options.manager.state = "NAVIGATING"; await page.goto(url, { waitUntil: "domcontentloaded" }); await this.guard(page)
      pagesVisited++
      const links = await page.locator('a[data-qa="serp-item__title"], a[data-qa="vacancy-serp__vacancy-title"]').evaluateAll(as => as.map(a => ({ href: (a as HTMLAnchorElement).href, title: (a.textContent ?? "").trim() })).filter(item => item.href))
      cardsFound += links.length
      const seen = new Set(results.map(r => r.canonicalUrl))
      for(const card of links) {
        const canonicalUrl = canonicalizeVacancyUrl(this.source,card.href).canonicalUrl
        if(seen.has(canonicalUrl)){duplicatesExcluded++;continue}seen.add(canonicalUrl)
        const vacancy: UnifiedVacancy = {source:this.source,canonicalUrl,title:card.title,company:{name:''},locations:[],description:'',descriptionText:'',skills:[],provenance:{},warnings:[],relevance:classifyRole(card.title)}
        results.push(vacancy);await request.onDiscovered?.(vacancy)
      }
      for(const vacancy of results.filter(r=>!r.descriptionText&&r.relevance!=='REJECTED')) {
        if(detailsVisited>=details)break;detailsVisited++
        try {Object.assign(vacancy,await this.detail(page,vacancy.canonicalUrl));await request.onDiscovered?.(vacancy)}catch(e){vacancy.warnings.push(String(e));await request.onDiscovered?.(vacancy)}
      }
    }
    const unique = deduplicate(results); duplicatesExcluded += results.length - unique.length; this.lastObservability = { searchQuery: request.query, pagesVisited, cardsFound, sponsoredExcluded, duplicatesExcluded, irrelevantExcluded, detailsVisited, vacanciesReturned: unique.length, validationErrors: unique.filter(item => item.warnings.length).length, durationMs: Date.now() - started }; this.options.manager.state = "COMPLETED"; return unique
  }
}

export class LinkedInBrowserAdapter extends BrowserJobAdapter {
  readonly source = "linkedin" as const
  async search(request: SearchRequest): Promise<UnifiedVacancy[]> {
    const started = Date.now(); let pagesVisited = 0, cardsFound = 0, sponsoredExcluded = 0, duplicatesExcluded = 0, irrelevantExcluded = 0, detailsVisited = 0
    const page = await this.options.manager.newPage(this.source); const results: UnifiedVacancy[] = []
    const pages = request.maxSearchPages ?? request.maxPages ?? 2, details = request.maxDetails ?? 5
    const locations = request.linkedinLocations ?? resolveLinkedInLocations(request.location)
    const coverage:NonNullable<SearchObservability["locations"]> = []
    for (const scope of locations) {
      const before = pagesVisited
      try { for (let p = 0; p < Math.min(2,pages); p++) {
      const url = linkedInJobsUrl(request.query, scope, p)
      this.options.manager.state = "NAVIGATING"; await page.goto(url, { waitUntil: "domcontentloaded" }); await this.guard(page)
      const observedLocation = await page.evaluate<string | null>(LINKEDIN_LOCATION_EXPRESSION)
      if (!checkLinkedInLocation(scope, page.url(), observedLocation)) throw new Error("LOCATION_UNVERIFIED: " + scope.label)
      pagesVisited++
      const links = await page.locator('a.base-card__full-link, a[href*="/jobs/view/"]').evaluateAll(as => as.map(a => ({ href: (a as HTMLAnchorElement).href, title: (a.textContent ?? "").trim() })).filter(item => item.href)); cardsFound += links.length
      const seen = new Set(results.map(r => r.canonicalUrl))
      for(const card of links) {
        const canonicalUrl = canonicalizeVacancyUrl(this.source,card.href).canonicalUrl
        if(seen.has(canonicalUrl)){duplicatesExcluded++;continue}seen.add(canonicalUrl)
        const vacancy: UnifiedVacancy = {source:this.source,canonicalUrl,title:card.title,company:{name:''},locations:[],description:'',descriptionText:'',skills:[],warnings:[],provenance:{title:makeProvenance(this.source, page.url(), "dom", "LinkedIn Jobs scope: "+scope.label)},relevance:classifyRole(card.title)}
        results.push(vacancy);await request.onDiscovered?.(vacancy)
      }
      }
      coverage.push({requestedLocation:scope.label,status:"BOUNDED",pages:pagesVisited-before})
      } catch(error) {
        coverage.push({requestedLocation:scope.label,status:pagesVisited>before?"PARTIAL":"SOURCE_UNAVAILABLE",pages:pagesVisited-before,error:String(error)})
        if(error instanceof BrowserAutomationError && ["CAPTCHA_DETECTED","ACCESS_DENIED","RATE_LIMITED"].includes(error.state))break
      }
    }
    for(const vacancy of results.filter(r=>!r.descriptionText&&r.relevance!=='REJECTED')) {
        if(detailsVisited>=details)break;detailsVisited++
        try {Object.assign(vacancy,await this.detail(page,vacancy.canonicalUrl));await request.onDiscovered?.(vacancy)}catch(e){vacancy.warnings.push(String(e));await request.onDiscovered?.(vacancy)}
    }
    const unique = deduplicate(results); duplicatesExcluded += results.length - unique.length; this.lastObservability = { searchQuery: request.query, pagesVisited, cardsFound, sponsoredExcluded, duplicatesExcluded, irrelevantExcluded, detailsVisited, vacanciesReturned: unique.length, validationErrors: unique.filter(item => item.warnings.length).length, durationMs: Date.now() - started, locations:coverage }; this.options.manager.state = "COMPLETED"; return unique
  }
}
