import { describe, expect, test } from "bun:test"
import { routeScrapeArgs } from "../tools/browser-automation/src/command-router.ts"
import { classifyAvailability } from "../tools/browser-automation/src/availability.ts"
import { reconcileApplication, type ApplicationHistory } from "../tools/browser-automation/src/history.ts"
import { processCollectedRecords } from "../tools/browser-automation/src/orchestrator.ts"

describe("Phase 3.1.1 scrape routing and gates", () => {
  test("scrape routes all sources and source-specific commands narrowly", () => {
    expect(routeScrapeArgs(["scrape"]).channels).toEqual(["HH", "LINKEDIN_JOBS", "LINKEDIN_POSTS", "LINKEDIN_FEED"])
    expect(routeScrapeArgs(["scrape", "hh.ru"]).channels).toEqual(["HH"])
    expect(routeScrapeArgs(["scrape", "linkedin"]).channels).toEqual(["LINKEDIN_JOBS", "LINKEDIN_POSTS", "LINKEDIN_FEED"])
  })
  test("archive fixture is excluded from active availability", () => {
    const result = classifyAvailability("В архиве с 10 сентября 2026 года. Работодатель больше не принимает отклики.", "hh")
    expect(result.status).toBe("ARCHIVED")
    expect(result.archivedAt).toBe("10 сентября 2026 года")
  })
  test("unknown is not treated as not applied", () => {
    const history: ApplicationHistory = { status: "APPLICATION_HISTORY_UNAVAILABLE", records: [] }
    const vacancy: any = { title: "CTO", company: { name: "Acme" }, canonicalUrl: "https://hh.ru/vacancy/1" }
    expect(reconcileApplication(vacancy, history).applicationStatus).toBe("APPLICATION_HISTORY_UNAVAILABLE")
  })
  test("application status gate separates new, review, applied and closed", () => {
    const base: any = { source: "linkedin", canonicalUrl: "https://www.linkedin.com/jobs/view/1", title: "CTO", company: { name: "Acme" }, locations: [], description: "full", descriptionText: "full", skills: [], provenance: {}, warnings: [], vacancyAvailabilityStatus: "ACTIVE", relevance: "MATCH" }
    const result = processCollectedRecords([
      { vacancy: { ...base, canonicalUrl: "https://x/1", applicationStatus: "NOT_APPLIED" }, channel: "LINKEDIN_JOBS" },
      { vacancy: { ...base, canonicalUrl: "https://x/2", applicationStatus: "UNKNOWN" }, channel: "LINKEDIN_JOBS" },
      { vacancy: { ...base, canonicalUrl: "https://x/3", applicationStatus: "APPLIED" }, channel: "LINKEDIN_JOBS" },
      { vacancy: { ...base, canonicalUrl: "https://x/4", applicationStatus: "NOT_APPLIED", vacancyAvailabilityStatus: "ARCHIVED" }, channel: "HH" },
    ])
    expect(result.records.map(r => [r.processingResult, r.reasonCode])).toEqual([["ADMITTED", undefined], ["QUARANTINED", "APPLICATION_STATUS_UNKNOWN"], ["EXCLUDED", "ALREADY_APPLIED"], ["QUARANTINED", "ARCHIVED"]])
    expect(result.invariant.admitted).toBe(1)
    expect(result.invariant.quarantined).toBe(2)
    expect(result.invariant.excluded).toBe(1)
  })
})
