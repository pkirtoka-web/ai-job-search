import { readFile } from "node:fs/promises"

export const ROLE_TAXONOMY = [
  { abbreviation: "CTO", expansionEn: "Chief Technology Officer", titleRu: "Технический директор", variants: ["CTO", "Chief Technology Officer", "Технический директор", "Директор по технологиям"] },
  { abbreviation: "CIO", expansionEn: "Chief Information Officer", titleRu: "Директор по информационным технологиям", variants: ["CIO", "Chief Information Officer", "Директор по информационным технологиям", "ИТ-директор"] },
  { abbreviation: "CDTO", expansionEn: "Chief Digital Transformation Officer", titleRu: "Директор по цифровой трансформации", variants: ["CDTO", "Chief Digital Transformation Officer", "Директор по цифровой трансформации", "Директор по цифровому развитию"] },
  { abbreviation: "HEAD_ENGINEERING", expansionEn: "Head of Engineering", titleRu: "Руководитель разработки", variants: ["Head of Engineering", "Руководитель разработки", "Директор по разработке", "Руководитель инженерного подразделения"] },
  { abbreviation: "HEAD_TECHNOLOGY", expansionEn: "Head of Technology", titleRu: "Директор по технологиям", variants: ["Head of Technology", "Директор по технологиям", "Руководитель технологического направления"] },
] as const

export type SourceType = "COMPANY_CAREER_SITE" | "JOB_BOARD" | "LINKEDIN" | "ATS" | "REFERENCE_ONLY" | "LINKEDIN_ONLY" | "URL_UNVERIFIED"
export type SourceEntry = { sourceEntryId: string; companyName: string; suppliedUrl: string | null; canonicalDomain: string | null; sourceType: SourceType; aliases: string[]; sourceCategory: string; originalLine: string; notes?: string }
export type SourceRegistryItem = SourceEntry & { sourceId: string; companyId: string; portalId: string | null; sourceGroupId: string; urlVerificationStatus: "SUPPLIED" | "URL_UNVERIFIED" | "REFERENCE_ONLY"; executionStatus: "PENDING" | "ALIAS" | "REFERENCE_ONLY" | "SEARCHED_WITH_RESULTS" | "SEARCHED_NO_MATCH" | "BLOCKED" | "CAREER_LISTING_NOT_FOUND" | "FAILED"; searchMethod: string; lastCheckedAt: string | null; redirectUrl: string | null; discoveredVacancies: number; errors: string[]; evidence: string[] }

function clean(value: string) { return value.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").replace(/[—–-]\s*$/, "").trim() }
function domainOf(url: string | null) { if (!url) return null; try { const parsed=new URL(url); if(!/^https?:$/.test(parsed.protocol)||parsed.username||parsed.password)return null; return parsed.hostname.toLowerCase().replace(/^www\./, "") } catch { return null } }
function categoryFor(line: string) { const s = line.toLowerCase(); if (/hh|headhunter|linkedin/.test(s)) return "JOB_SEARCH"; if (/банк|bank|tinkoff|t-банк|qiwi|finam|sber|vtb|газпром/.test(s)) return "BANKS_FINTECH"; if (/ozon|wildberries|x5|magnit|lamoda|lenta|ашан|dns|retail|market/.test(s)) return "ECOMMERCE_RETAIL"; return "TECH_TELECOM_OTHER" }
function typeFor(company: string, url: string | null, line: string): SourceType { const s = `${company} ${url ?? ""} ${line}`.toLowerCase(); if (/work_in_hh|article\//.test(s)) return "REFERENCE_ONLY"; if (/linkedin only|через linkedin|публикуются через linkedin/.test(s)) return "LINKEDIN_ONLY"; if (/linkedin/.test(s)) return "LINKEDIN"; if (/hh\.ru/.test(s)) return "JOB_BOARD"; return url ? "COMPANY_CAREER_SITE" : "URL_UNVERIFIED" }

export function parseSourceText(raw: string): { roles: typeof ROLE_TAXONOMY; entries: SourceEntry[] } {
  const entries: SourceEntry[] = []
  const lines = raw.split(/\r?\n/).map(clean).filter(Boolean)
  for (const [index, line] of lines.entries()) {
    const linkedInOnlyLine = /linkedin\s*[-—–]\s*linkedin\.com/i.test(line)
    const explicitUrls = linkedInOnlyLine ? [] : [...line.matchAll(/https?:\/\/[^\s)]+/gi)].map(m => m[0].replace(/[.,;]+$/, ""))
    const bareUrls = explicitUrls.length ? [] : [...line.matchAll(/(?<![@\w])(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[a-z0-9_?=&%./-]+)?/gi)].map(m => `https://${m[0].replace(/[.,;:]+$/, "")}`)
    const urls = [...new Set([...explicitUrls, ...bareUrls])]
    const hasSourceMarker = urls.length > 0 || /linkedin only|через linkedin|точн(ой|ой) ссылк|карьерн(ый|ом) сайт|источник(и)? для поиска/i.test(line)
    if (!hasSourceMarker || /^задача:|^источник/i.test(line)) continue
    const beforeUrl = clean(line.split(/https?:\/\//i)[0].split(/(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+/i)[0]).replace(/[:—–-]\s*$/, "").trim()
    const companyName = linkedInOnlyLine ? "LinkedIn" : beforeUrl.replace(/^(?:[-*]\s*)/, "") || (domainOf(urls[0]) ?? `Source entry ${index + 1}`)
    const suppliedUrl = domainOf(urls[0]) ? urls[0] : null
    const sourceType = typeFor(companyName, suppliedUrl, line)
    entries.push({ sourceEntryId: `source-entry-${String(index + 1).padStart(3, "0")}`, companyName, suppliedUrl, canonicalDomain: domainOf(suppliedUrl), sourceType, aliases: [], sourceCategory: categoryFor(line), originalLine: line, notes: suppliedUrl ? undefined : line })
  }
  return { roles: ROLE_TAXONOMY, entries }
}

export function buildSourceRegistry(entries: SourceEntry[], checkedAt: string | null = null): SourceRegistryItem[] {
  const byDomain = new Map<string, SourceRegistryItem>()
  return entries.map(entry => {
    const address=entry.suppliedUrl&&entry.canonicalDomain?new URL(entry.suppliedUrl):null
    const key = address ? entry.canonicalDomain+address.pathname.replace(/\/+$/,'')+address.search : entry.sourceEntryId
    const existing = entry.canonicalDomain ? byDomain.get(key) : undefined
    if (existing) { existing.aliases = [...new Set([...existing.aliases, entry.companyName])]; return { ...entry, sourceId: entry.sourceEntryId, companyId: `company-${entry.sourceEntryId.replace("source-entry-", "")}`, portalId: existing.portalId, sourceGroupId: existing.sourceGroupId, aliases: [existing.companyName, ...existing.aliases], urlVerificationStatus: entry.sourceType === "URL_UNVERIFIED" ? "URL_UNVERIFIED" : "SUPPLIED", executionStatus: "ALIAS", searchMethod: existing.searchMethod, lastCheckedAt: existing.lastCheckedAt, redirectUrl: existing.redirectUrl, discoveredVacancies: 0, errors: [], evidence: [`Alias of ${existing.sourceId}`] } }
    const sourceId = `source-${String(byDomain.size + 1).padStart(3, "0")}`
    const companyId = `company-${entry.sourceEntryId.replace("source-entry-", "")}`
    const portalId = entry.canonicalDomain ? `portal-${entry.canonicalDomain.replace(/[^a-z0-9]+/g, "-")}` : null
    const item: SourceRegistryItem = { ...entry, sourceId: entry.sourceEntryId, companyId, portalId, sourceGroupId: portalId ?? companyId, urlVerificationStatus: entry.sourceType === "URL_UNVERIFIED" ? "URL_UNVERIFIED" : entry.sourceType === "REFERENCE_ONLY" ? "REFERENCE_ONLY" : "SUPPLIED", executionStatus: entry.sourceType === "REFERENCE_ONLY" ? "REFERENCE_ONLY" : "PENDING", searchMethod: entry.sourceType === "REFERENCE_ONLY" ? "none" : "ChromeDevToolsMCP direct navigation and listing inspection", lastCheckedAt: checkedAt, redirectUrl: null, discoveredVacancies: 0, errors: [], evidence: [] }
    if (entry.canonicalDomain) byDomain.set(key, item)
    return item
  })
}

export async function loadSourceRegistry(path: string) { return buildSourceRegistry(parseSourceText(await readFile(path, "utf8")).entries) }
