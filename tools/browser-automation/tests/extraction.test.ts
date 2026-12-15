import { describe, expect, test } from "bun:test"
import { canonicalizeUrl, cleanText, deduplicate, parseSalary } from "../src/extraction"

describe("offline browser extraction helpers", () => {
  test("cleans visible text and canonicalizes URLs", () => {
    expect(cleanText("  Senior\u00a0Engineer\n\n\n Remote ")).toBe("Senior Engineer\n\n Remote")
    expect(canonicalizeUrl("https://example.test/jobs/1/?utm_source=x#details")).toBe("https://example.test/jobs/1/?utm_source=x")
  })
  test("normalizes a salary range without network", () => {
    expect(parseSalary("100 000 - 150 000 RUB / month")).toMatchObject({ min: 100000, max: 150000, currency: "RUB", period: "month" })
  })
  test("deduplicates by canonical URL", () => {
    const item = { source: "hh" as const, canonicalUrl: "https://x.test/1", title: "x", company: { name: "c" }, locations: [], description: "", skills: [], provenance: {}, warnings: [] }
    expect(deduplicate([item, { ...item }])).toHaveLength(1)
  })
})
