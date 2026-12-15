import { canonicalizeVacancyUrl, classifyRole, enrichSemantics, htmlToText, makeProvenance, parseSalary } from "./extraction.ts"
import type { UnifiedVacancy } from "./model.ts"

export const GOLDEN_FIXTURES = [
  { id: "fixture-synergy", title: "IT CTO", company: "Synergy of Lake Technology", url: "https://fixture.hh.ru/vacancy/10000001?utm_source=smoke", html: "<h2>Responsibilities</h2><p>Remote CTO role. Lead technology strategy.</p>" },
  { id: "fixture-nauka", title: "IT CTO", company: "NAUKA", url: "https://fixture.hh.ru/vacancy/10000002?from=search", html: "<p>Onsite role. Java, RAG, CI/CD. Lead engineering teams.</p>" },
  { id: "fixture-plat", title: "Fintech CTO", company: "Плати по всему миру", url: "https://fixture.hh.ru/vacancy/10000003", html: "<p>Payments platform. Fintech. PCI DSS.</p>" },
  { id: "fixture-satory", title: "Technology CTO", company: "Satory Company", url: "https://fixture.hh.ru/vacancy/10000004", html: "<p>Onsite technology leadership. Kazakh language required.</p>" },
  { id: "fixture-auto", title: "Vehicle Maintenance Manager", company: "Автошкола За рулём", url: "https://fixture.hh.ru/vacancy/10000005", html: "<p>Vehicle maintenance and workshop operations.</p>" },
  { id: "fixture-smartco", title: "CTO", company: "Smartco", url: "https://fixture.hh.ru/vacancy/10000006", html: "<p>Salary 600 USD per month. Future conditional payments may apply.</p>", salary: "600 USD / month" },
]

export function normalizeFixture(item: typeof GOLDEN_FIXTURES[number]): UnifiedVacancy {
  const identity = canonicalizeVacancyUrl("hh", item.url)
  const descriptionText = htmlToText(item.html)
  const semantic = enrichSemantics(descriptionText, item.html, "hh", item.url)
  return { source: "hh", sourceId: identity.sourceId, vacancyKey: identity.vacancyKey, canonicalUrl: identity.canonicalUrl, originalUrl: identity.originalUrl, resolvedUrl: identity.resolvedUrl, title: item.title, company: { name: item.company }, locations: [], descriptionHtml: item.html, descriptionText, description: descriptionText, seniority: semantic.seniority, function: semantic.function, industry: semantic.industry, remotePolicy: semantic.remotePolicy, skills: semantic.skills, managementSkills: semantic.managementSkills, languages: semantic.languages, experience: semantic.experience, salary: item.salary ? parseSalary(item.salary) : undefined, provenance: { title: makeProvenance("hh", item.url, "fixture", item.title), description: makeProvenance("hh", item.url, "fixture", descriptionText.slice(0, 240)), semantic: semantic.provenance.semantic }, warnings: semantic.warnings, relevance: classifyRole(item.title) }
}
