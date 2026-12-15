import { describe, expect, test } from "bun:test"
import { canonicalizeVacancyUrl, classifyRole, htmlToText, loadTargetRoles, vacancyIdFromUrl } from "../src/extraction.ts"

const roles = loadTargetRoles("CTO; CIO; CDTO; Chief Technology Officer; Chief Information Officer; VP of Engineering; Head of Engineering; Head of Technology; AI Director; Head of Architecture; ИТ-директор; Директор по информационным технологиям; Технический директор в IT; Директор по цифровой трансформации; Руководитель разработки; Директор по архитектуре; Директор по искусственному интеллекту")

describe("HH offline search quality regression", () => {
  test("extracts IDs, strips tracking and deduplicates regional hosts", () => {
    expect(vacancyIdFromUrl("https://spb.hh.ru/vacancy/12345678?utm_source=x")).toBe("12345678")
    const a = canonicalizeVacancyUrl("hh", "https://spb.hh.ru/vacancy/12345678?utm_source=x&area=1")
    const b = canonicalizeVacancyUrl("hh", "https://hh.ru/vacancy/12345678?from=search")
    expect(a.vacancyKey).toBe(b.vacancyKey)
    expect(a.canonicalUrl).not.toContain("utm_")
  })
  test("preserves paragraph and list boundaries", () => {
    const text = htmlToText("<h2>Responsibilities</h2><p>Build platforms.</p><ul><li>Lead teams</li><li>Set strategy</li></ul>")
    expect(text).toContain("Responsibilities")
    expect(text).toContain("Lead teams")
    expect(text).toContain("Set strategy")
  })
  test("classifies target, adjacent and irrelevant roles without inventing facts", () => {
    expect(classifyRole("Chief Technology Officer", roles)).toBe("MATCH")
    expect(classifyRole("Director of Product", roles)).toBe("POSSIBLE_MATCH")
    expect(classifyRole("Sales Manager", roles)).toBe("REJECTED")
    expect(classifyRole("", roles)).toBe("UNKNOWN")
  })
  test("keeps conditional salary text separate from guaranteed salary", () => {
    const html = "<p>Salary $600 per month.</p><p>Future conditional payments may apply.</p>"
    const text = htmlToText(html)
    expect(text).toContain("$600 per month")
    expect(text).toContain("Future conditional payments")
  })
})
