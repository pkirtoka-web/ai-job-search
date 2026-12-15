import { describe, expect, test } from "bun:test"
import { GOLDEN_FIXTURES, normalizeFixture } from "../tools/browser-automation/src/golden-fixtures.ts"

describe("CLI output contract on golden local fixtures", () => {
  test("serializes all required fields and evidence", () => {
    for (const item of GOLDEN_FIXTURES.map(normalizeFixture)) {
      expect(item.sourceId).toBeDefined(); expect(item.vacancyKey).toBeDefined(); expect(item.canonicalUrl).toBeDefined()
      expect(item.descriptionText).not.toMatch(/<[^>]+>/); expect(item.provenance.description).toBeDefined(); expect(item.warnings).toBeDefined()
    }
  })
  test("keeps semantic facts and separates conditional Smartco compensation", () => {
    const records = GOLDEN_FIXTURES.map(normalizeFixture)
    const synergy = records.find(item => item.company.name === "Synergy of Lake Technology")!
    const nauka = records.find(item => item.company.name === "NAUKA")!
    const smartco = records.find(item => item.company.name === "Smartco")!
    expect(synergy.remotePolicy).toBe("remote"); expect(nauka.skills).toEqual(expect.arrayContaining(["Java", "RAG", "CI/CD"]))
    expect(smartco.salary).toMatchObject({ min: 600, max: 600, currency: "USD", period: "month" }); expect(smartco.descriptionText).toContain("Future conditional")
  })
})
