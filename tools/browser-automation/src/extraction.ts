import type { Page } from "playwright"
import type { BrowserSource, FieldProvenance, Provenance, RelevanceState, UnifiedVacancy } from "./model.ts"

export const cleanText = (value: string | null | undefined): string =>
  (value ?? "").replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim()

export function htmlToText(html: string): string {
  return cleanText(html.replace(/<\/?(p|div|section|h[1-6]|li|br)[^>]*>/gi, match => /<\/?(h[1-6]|li)[^>]*>/i.test(match) ? "\n" : "\n\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">"))
}

export function canonicalizeUrl(value: string): string {
  try { const url = new URL(value); url.hash = ""; return url.toString().replace(/\/$/, "") } catch { return value.trim() }
}

export function parseSalary(raw: string): UnifiedVacancy["salary"] {
  const text = cleanText(raw)
  const numbers = [...text.matchAll(/[\d\s.,]+/g)].map(m => Number(m[0].replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."))).filter(value => Number.isFinite(value) && value > 0)
  return { raw: text, min: numbers[0], max: numbers[1] ?? numbers[0], currency: text.match(/(?:₽|руб|RUB|€|EUR|\$|USD)/i)?.[0], period: text.match(/(?:month|месяц|year|год|hour|час)/i)?.[0] }
}

export async function jsonLd(page: Page): Promise<unknown[]> {
  return page.locator('script[type="application/ld+json"]').evaluateAll(nodes => nodes.flatMap(node => {
    try { const value = JSON.parse(node.textContent ?? ""); return Array.isArray(value) ? value : [value] } catch { return [] }
  }))
}

export function makeProvenance(source: BrowserSource, url: string, method: string, selector?: string): Provenance {
  return { source, url, method, selector, capturedAt: new Date().toISOString() }
}

export function deduplicate(items: UnifiedVacancy[]): UnifiedVacancy[] {
  const seen = new Set<string>()
  return items.filter(item => { const key = item.canonicalUrl || `${item.company.name}|${item.title}|${item.locations.join("|")}`.toLowerCase(); if (seen.has(key)) return false; seen.add(key); return true })
}

export const TARGET_ROLE_TERMS = ["CTO", "CIO", "CDTO", "Chief Technology Officer", "Chief Information Officer", "VP of Engineering", "Head of Engineering", "Head of Technology", "AI Director", "Head of Architecture", "ИТ-директор", "Директор по информационным технологиям", "Технический директор в IT", "Директор по цифровой трансформации", "Руководитель разработки", "Директор по архитектуре", "Директор по искусственному интеллекту"]

export function loadTargetRoles(markdown: string): string[] {
  const line = markdown.split(/\r?\n/).find(value => value.startsWith("CTO; CIO; CDTO;"))
  return line ? line.split(";").map(value => value.trim()).filter(Boolean) : TARGET_ROLE_TERMS
}

export function classifyRole(title: string, roles = TARGET_ROLE_TERMS): RelevanceState {
  const value = title.toLocaleLowerCase()
  if (!value) return "UNKNOWN"
  if (roles.some(role => {
    const normalized = role.toLocaleLowerCase()
    return value === normalized || value.startsWith(`${normalized} `) || value.endsWith(` ${normalized}`) || value.includes(` ${normalized} `)
  })) return "MATCH"
  if (/(director|директор|head|руководитель|chief|vp|cto|cio|cdto|архитектур)/i.test(value)) return "POSSIBLE_MATCH"
  return "REJECTED"
}

export function vacancyIdFromUrl(input: string): string | undefined {
  const match = input.match(/(?:vacancy|jobs\/view)[^\d]*(\d{4,})/i)
  return match?.[1]
}

export function canonicalizeVacancyUrl(source: BrowserSource, input: string) {
  const originalUrl = input
  const url = new URL(input)
  const sourceId = vacancyIdFromUrl(input)
  for (const key of [...url.searchParams.keys()]) if (/^(utm_|clid|from|hhtm|query|search|area|page)/i.test(key)) url.searchParams.delete(key)
  url.hash = ""
  const canonicalUrl = url.toString().replace(/\/$/, "")
  return { source, sourceId, vacancyKey: sourceId ? `${source}:${sourceId}` : `${source}:${canonicalUrl}`, canonicalUrl, originalUrl, resolvedUrl: input }
}

export function classifySalary(raw: string): UnifiedVacancy["salary"] {
  return parseSalary(raw)
}

export function fieldProvenance(source: BrowserSource, sourceUrl: string, method: string, evidence?: string): FieldProvenance {
  return { source, sourceUrl, method, ...(evidence ? { evidence } : {}), capturedAt: new Date().toISOString() }
}

export function enrichSemantics(text: string, html: string, source: BrowserSource, sourceUrl: string) {
  const lower = text.toLocaleLowerCase()
  const warnings: string[] = []
  const skills = ["Java", "RAG", "CI/CD", "Python", "AWS", "Azure", "Kubernetes", "TOGAF", "ArchiMate", "PCI DSS", "payments"].filter(value => new RegExp(`(?<![\\p{L}\\p{N}])${value}(?![\\p{L}\\p{N}])`, 'iu').test(text))
  const managementSkills = ["team leadership", "управлен", "стратеги", "lead teams", "руководство"].filter(value => lower.includes(value.toLocaleLowerCase()))
  const languagePatterns: Array<[string, RegExp]> = [["казахский", /казахск|kazakh/i], ["русский", /русск|russian/i], ["английский", /английск|english/i]]
  const languages = languagePatterns.filter(([, pattern]) => pattern.test(text)).map(([name]) => name)
  const seniority = /(cto|cio|cdto|chief|vp|директор|head|руководитель)/i.test(text) ? "executive/leadership" : undefined
  const automotive = /\bvehicle\b|vehicle maintenance|автопарк|механик|автомобильн(?:ый|ого|ом)|ремонт автомобилей|транспортного отдела/i.test(text)
  const fintech = /fintech|payments|pci dss|банк|bank|обмен[ае] криптовалют/i.test(text)
  const functionValue = automotive ? "Vehicle Maintenance" : fintech ? "Technology / Financial Technology" : /smart city|видеонаблюд|городск.*платформ/i.test(text) ? "Smart City / Technology" : /java|software engineering|разработк|ci\/cd|rag/i.test(text) ? "Software Engineering / Technology" : /(ai|machine learning|искусствен)/i.test(text) ? "AI / Technology" : undefined
  const industry = automotive ? "Automotive" : fintech ? "Fintech" : /(smart city|видеонаблюд|телеком)/i.test(text) ? "Smart City / Technology" : undefined
  const remotePolicy: UnifiedVacancy["remotePolicy"] = /(remote|удал[её]н|дистанцион)/i.test(text) ? "remote" : /(hybrid|гибрид)/i.test(text) ? "hybrid" : /(onsite|office|офис|на месте)/i.test(text) ? "onsite" : "unknown"
  const experience = text.match(/(?:опыт|experience|не менее)[^.!\n]{0,100}(?:\d+\+?\s*(?:years?|лет|года))/i)?.[0]
  if (!seniority) warnings.push("Seniority not explicitly established")
  if (remotePolicy === "unknown") warnings.push("Work format not established")
  const languageRequirements = languages.map(language => ({ language, required: /(обязательно|required|свободно|рабочий|C1\+?)/i.test(text), level: text.match(new RegExp(`${language === "казахский" ? "казахск|kazakh" : language === "русский" ? "русск|russian" : "английск|english"}[^.\n]{0,45}`, "i"))?.[0] }))
  const mandatoryRequirements = text.match(/(?:требования|кого ищем|обязательно|required)[\s\S]{0,400}/i)?.[0] ? [text.match(/(?:требования|кого ищем|обязательно|required)[\s\S]{0,400}/i)![0].slice(0, 400)] : []
  const preferredRequirements = text.match(/(?:будет преимуществом|преимуществом|preferred)[\s\S]{0,300}/i)?.[0] ? [text.match(/(?:будет преимуществом|преимуществом|preferred)[\s\S]{0,300}/i)![0].slice(0, 300)] : []
  if (experience && /2018/.test(experience)) warnings.push("Year in company context was not treated as required experience")
  return { seniority, function: functionValue, industry, remotePolicy, skills, managementSkills, languages, languageRequirements, experience, mandatoryRequirements, preferredRequirements, warnings, provenance: { semantic: makeProvenance(source, sourceUrl, "deterministic-description", text.slice(0, 280)) } }
}
