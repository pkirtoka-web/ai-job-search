import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { parseSourceText, buildSourceRegistry } from "../tools/browser-automation/src/source-registry.ts"
import { createSourceExecutionLedger, selectPendingPortalBatch } from "../tools/browser-automation/src/source-execution.ts"

describe("Phase 3.2 Source.txt discovery", () => {
  const raw = readFileSync("job_scraper/Source.txt", "utf8")
  const parsed = parseSourceText(raw)
  test("parses five role families and the complete catalog", () => {
    expect(parsed.roles.length).toBe(5)
    expect(parsed.entries.length).toBeGreaterThan(50)
    expect(parsed.roles.find(x => x.abbreviation === "CTO")?.variants).toContain("Технический директор")
    expect(parsed.roles.find(x => x.abbreviation === "CIO")?.expansionEn).toBe("Chief Information Officer")
  })
  test("keeps direct URLs, reference-only and uncertain records", () => {
    const registry = buildSourceRegistry(parsed.entries)
    expect(registry.some(x => x.sourceType === "REFERENCE_ONLY")).toBe(true)
    expect(registry.some(x => x.sourceType === "URL_UNVERIFIED")).toBe(true)
    expect(registry.some(x => x.suppliedUrl === "https://career.sber.ru")).toBe(true)
    expect(new Set(registry.filter(x => x.canonicalDomain).map(x => x.canonicalDomain)).size).toBeGreaterThan(30)
  })
  test("does not turn direct navigation into a false vacancy search success", () => {
    const registry = buildSourceRegistry(parsed.entries)
    const url = registry.find(x => x.suppliedUrl)?.suppliedUrl
    const ledger = createSourceExecutionLedger(registry, "test-run", ["CTO"], new Set(url ? [url] : []))
    const item = ledger.find(x => x.suppliedUrl === url)
    expect(item?.actualUrlOpened).toBe(url)
    expect(item?.status).toBe("NOT_TESTED_BUDGET")
    expect(item?.relevantVacanciesFound).toBe(0)
  })
  test("continuation selects pending unique portals without repeating terminal sources", () => {
    const registry: any[] = buildSourceRegistry(parsed.entries)
    registry[0].executionStatus = "SEARCHED_NO_MATCH"
    const batch = selectPendingPortalBatch(registry, 8)
    expect(batch.length).toBeLessThanOrEqual(8)
    expect(batch.some(x => x.sourceEntryId === registry[0].sourceEntryId)).toBe(false)
  })
})
