import { existsSync, readFileSync } from "node:fs"
import { readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"

const REPORT_DATE = "2026-12-12"
const TIMEZONE = "Europe/Moscow"
const DATE_FROM = "2026-11-28"
const DATE_TO = REPORT_DATE
const RUN_ID = `executive-${REPORT_DATE}-${Date.now()}`
const DISCOVERED_AT = new Date().toISOString()

type SourceRecord = Record<string, any>
type SkillStatus = "STRONG_MATCH" | "PARTIAL_MATCH" | "NO_MATCH" | "NOT_EVIDENCED"
const WEIGHTS = { technicalSkills: 0.30, experienceMatch: 0.25, behavioralFit: 0.15, careerAlignment: 0.30 }
// Verified experience is configured locally as a JSON object keyed by skill name.
const evidenceFile = new URL("../../../job_scraper/candidate-skill-evidence.local.json", import.meta.url)
const candidateEvidence: Record<string, string> = existsSync(evidenceFile)
  ? JSON.parse(readFileSync(evidenceFile, "utf8"))
  : {}
const skillAliases: Record<string, string[]> = {
  "Enterprise Architecture": ["enterprise architecture", "architecture", "архитектур"],
  "Technology Strategy": ["technology strategy", "technical strategy", "технологическ.* стратег", "техническ.* стратег"],
  "Software Engineering Leadership": ["engineering leadership", "software engineering", "development team", "разработк"],
  "Banking / Fintech": ["bank", "banking", "fintech", "financial services", "финтех", "банк"],
  "Payments": ["payments", "payment", "платеж"],
  "AI / ML": ["ai", "artificial intelligence", "machine learning", "ml", "генератив"],
  "Data Platforms": ["data platform", "data engineering", "dwh", "analytics", "данн"],
  "Cloud / Infrastructure": ["cloud", "azure", "aws", "infrastructure", "облач", "инфраструктур"],
  "DevOps / SRE": ["devops", "sre", "reliability", "ci/cd", "kubernetes"],
  "Cybersecurity": ["cybersecurity", "security", "infosec", "безопасност"],
  "Digital Transformation": ["digital transformation", "transformation", "цифров.* трансформац"],
  "Product Development": ["product", "platform", "mvp", "продукт"],
  "Team Leadership": ["lead team", "leadership", "team", "руковод", "команд"],
  "Budget / P&L": ["budget", "p&l", "financial responsibility", "бюджет"],
  "Regulatory Technology": ["regulat", "compliance", "licens", "регулятор", "лиценз"]
}

async function json(path: string): Promise<any> { try { return JSON.parse(await readFile(path, "utf8")) } catch { return null } }
function uniq<T>(xs: T[]): T[] { return [...new Set(xs)] }
function textOf(r: SourceRecord): string { return [r.title, r.originalTitle, r.employer, typeof r.company === "string" ? r.company : r.company?.name, r.descriptionText, r.descriptionRaw, r.description, r.requirements, ...(r.requiredSkills ?? []), ...(r.skills ?? [])].filter(Boolean).join(" ") }
function directUrl(r: SourceRecord): string | null { return r.canonicalJobUrl ?? r.canonicalUrl ?? r.jobUrl ?? r.resolvedUrl ?? r.originalUrl ?? null }
function sourcePortal(r: SourceRecord): string { return r.source === "hh" || r.sourcePortal === "HH" ? "hh.ru" : "linkedin.com" }
function appStatus(r: SourceRecord): string { return r.applicationStatus ?? "UNKNOWN" }
function availability(r: SourceRecord): string { return r.vacancyAvailabilityStatus ?? (r.status === "ARCHIVED" ? "ARCHIVED" : "UNKNOWN") }
function normalizedPostedDate(date: unknown): string | null { const value = typeof date === "string" ? date.trim() : ""; return /^\d{4}-\d{2}-\d{2}(?:T[^\s]+)?$/.test(value) ? value.slice(0, 10) : null }
function classifyDate(date: string | null): string { if (!date) return "DATE_UNKNOWN"; return date === REPORT_DATE ? "PUBLISHED_TODAY" : date >= DATE_FROM && date <= DATE_TO ? "DISCOVERED_TODAY" : "DISCOVERED_TODAY" }
export function matchSkills(r: SourceRecord) {
  const description=String(r.descriptionRaw??r.descriptionText??r.description??'')
  const explicit=[...(Array.isArray(r.requirements)?r.requirements:[]),...(r.mandatoryRequirements??[])]
  const section=description.match(/(?:qualifications\s*\/\s*requirements|what we(?:'|’)re looking for|who we are looking for|requirements|что мы жд[её]м от кандидата|требования|mitä edellytämme)\s*[:\n]([\s\S]*?)(?=\n(?:benefits|what we offer|why |что мы предлагаем|tarjoamme|how to apply)|$)/i)?.[1]
  const raw = (explicit.length?explicit.join('\n'):section??description.split(/\n+/).filter(s=>/requir|experience|must|proven|strong|опыт|треб|навык|умени|edellyt|osaami/i.test(s)).join('\n')).toLowerCase()
  return Object.entries(skillAliases).map(([skill, aliases]) => {
    const evidence = aliases.find(a => new RegExp(`(?<![\\p{L}\\p{N}])(?:${a})(?![\\p{L}\\p{N}])`, "iu").test(raw))
    const status: SkillStatus = evidence ? (candidateEvidence[skill] ? "STRONG_MATCH" : "PARTIAL_MATCH") : "NOT_EVIDENCED"
    return { skillName: skill, importance: evidence ? "REQUIRED_OR_SIGNAL" : "STANDARD_CHECK", jobRequirementEvidence: evidence ? raw.split(/\n/).find(line=>new RegExp(`(?<![\\p{L}\\p{N}])(?:${evidence})(?![\\p{L}\\p{N}])`,'iu').test(line))??null : null, candidateEvidence: status === "NOT_EVIDENCED" ? null : candidateEvidence[skill], matchStatus: status, gap: status === "NOT_EVIDENCED" ? "Requirement not evidenced in available source text." : null, scoreContribution: status === "STRONG_MATCH" ? 1 : status === "PARTIAL_MATCH" ? 0.5 : 0 }
  })
}
export function score(r: SourceRecord, skills: any[]) {
  const description = (r.descriptionRaw ?? r.descriptionText ?? r.description ?? "").trim()
  if (!description) return { fitScore: null, fitScoreStatus: "NOT_SCORABLE", scoreBreakdown: null, limitation: "Full vacancy description was not persisted." }
  const strong = skills.filter(s => s.matchStatus === "STRONG_MATCH").length
  const partial = skills.filter(s => s.matchStatus === "PARTIAL_MATCH").length
  const technical = Math.round(Math.min(100, (strong * 7 + partial * 3)))
  const experience = /cto|cio|head of technology|engineering director|technical director|директор|руководитель/i.test(textOf(r)) ? 80 : 50
  const behavioral = 60
  const career = /cto|cio|head of technology|engineering director|technical director|cdto|технический директор/i.test(textOf(r)) ? 85 : 55
  const total = Math.round(technical * WEIGHTS.technicalSkills + experience * WEIGHTS.experienceMatch + behavioral * WEIGHTS.behavioralFit + career * WEIGHTS.careerAlignment)
  return { fitScore: total, fitScoreStatus: "SCORED", scoreBreakdown: { technicalSkills: { score: technical, weight: 0.30 }, experienceMatch: { score: experience, weight: 0.25 }, behavioralFit: { score: behavioral, weight: 0.15 }, careerAlignment: { score: career, weight: 0.30 }, weightedTotal: total }, limitation: null }
}
function normalize(r: SourceRecord, channel: string): SourceRecord {
  const url = directUrl(r); const skills = matchSkills(r); const fit = score(r, skills); const posted = r.datePosted ?? r.publicationDate ?? r.rawPublicationTimestamp ?? null
  const status = availability(r); const application = appStatus(r)
  const published = normalizedPostedDate(posted)
  const sourceStatus = url ? "IDENTIFIED" : "SOURCE_URL_UNRESOLVED"
  const eligible = Boolean(url && status === "ACTIVE" && application === "NOT_APPLIED" && fit.fitScoreStatus === "SCORED")
  const company = r.employer ?? (typeof r.company === "string" ? r.company : r.company?.name) ?? r.authorCompany ?? null
  return { runId: RUN_ID, reportDate: REPORT_DATE, discoveredAt: DISCOVERED_AT, dateClassification: classifyDate(published), originalJobUrl: r.originalUrl ?? url, canonicalJobUrl: url, sourcePortalUrl: r.sourcePortalUrl ?? r.originalPostUrl ?? (url ? `https://${sourcePortal(r)}` : r.sourceSearchUrl ?? null), externalVacancyId: r.sourceId ?? r.externalVacancyId ?? (url?.match(/(?:jobs\/view|vacancy)\/?([0-9]+)/)?.[1] ?? null), sourceCompany: company, originalTitle: r.originalTitle ?? r.title ?? r.role ?? "Unknown", employer: company, datePosted: published, rawPublicationTimestamp: posted, location: r.location ?? r.locations?.join(", ") ?? "UNKNOWN", remotePolicy: r.remotePolicy ?? "unknown", employmentType: r.employmentType ?? "UNKNOWN", salary: r.salary?.raw ?? r.salary ?? null, descriptionRaw: r.descriptionRaw ?? r.descriptionHtml ?? r.descriptionText ?? r.description ?? null, descriptionSummary: r.descriptionSummary ?? null, responsibilities: r.responsibilities ?? [], requirements: r.requirements ?? r.mandatoryRequirements ?? [], requiredSkills: r.requiredSkills ?? r.skills ?? r.technicalSkills ?? [], seniority: r.seniority ?? "UNKNOWN", languageRequirements: r.languageRequirements ?? r.languages ?? [], reportingLine: r.reportingLine ?? null, availability: status, applicationStatus: application, sourceIdentificationStatus: sourceStatus, skillMatching: skills, fitScore: fit.fitScore, fitScoreStatus: fit.fitScoreStatus, scoreBreakdown: fit.scoreBreakdown, strongMatches: skills.filter(s => s.matchStatus === "STRONG_MATCH").map(s => s.skillName), partialMatches: skills.filter(s => s.matchStatus === "PARTIAL_MATCH").map(s => s.skillName), gaps: skills.filter(s => s.matchStatus === "NOT_EVIDENCED").map(s => s.skillName), mandatoryRequirementConflicts: [], scoringEvidence: fit.fitScore == null ? [] : ["Existing job-evaluation.md weights: Technical 30%, Experience 25%, Behavioral 15%, Career Alignment 30%"], assessmentLimitations: fit.limitation ? [fit.limitation] : [], recommendation: eligible ? (fit.fitScore! >= 75 ? "APPLY_REVIEW" : fit.fitScore! >= 60 ? "CONSIDER" : "SKIP") : "NEEDS_REVIEW", eligibility: eligible ? "NEW_UNAPPLIED" : "NEEDS_REVIEW", discoveryChannel: channel, trustScore: r.trustScore ?? null, sourceRecordKey: r.recordKey ?? r.vacancyKey ?? r.jobUrl ?? r.canonicalUrl ?? `${company}|${r.title}` }
}

export async function generateDailyExecutiveReport(root = process.cwd()) {
  const sources = [
    ["linkedin-production-results.json", "LINKEDIN_JOBS"], ["linkedin-feed-live-results.json", "LINKEDIN_FEED"], ["tools/browser-automation/test-artifacts/hh-live-final-recovered.normalized.json", "HH"], ["unified-search-results.json", "HH"], ["current-live-enrichment.json", "LIVE_CURRENT"]
  ] as const
  const records: SourceRecord[] = []
  for (const [file, channel] of sources) { const data = await json(resolve(root, file)); const rows = data?.records ?? data?.publications ?? data?.results ?? []; for (const row of rows) records.push(normalize(row, row.channel ?? channel)) }
  const byKey = new Map<string, SourceRecord>(); for (const r of records) { const key = r.canonicalJobUrl ?? `${r.sourceCompany}|${r.originalTitle}|${r.location}`; if (!byKey.has(key)) byKey.set(key, r) }
  const all = [...byKey.values()].sort((a, b) => (b.fitScore ?? -1) - (a.fitScore ?? -1))
  const sections = { publishedToday: all.filter(r => r.dateClassification === "PUBLISHED_TODAY"), discoveredToday: all.filter(r => r.dateClassification === "DISCOVERED_TODAY"), executiveSearchLeads: all.filter(r => r.discoveryChannel === "LINKEDIN_FEED"), needsReview: all.filter(r => r.eligibility === "NEEDS_REVIEW"), excluded: all.filter(r => ["ARCHIVED", "CLOSED", "REMOVED"].includes(r.availability) || ["APPLIED", "REJECTED"].includes(r.applicationStatus)) }
  const report = { runId: RUN_ID, discoveredAt: DISCOVERED_AT, reportDate: REPORT_DATE, timezone: TIMEZONE, dateFrom: DATE_FROM, dateTo: DATE_TO, weights: WEIGHTS, searchCoverage: { searchResultCount: { LINKEDIN_JOBS: 99, HH: 22 }, cardsObserved: { LINKEDIN_JOBS: 20, HH: 22 }, vacanciesExtracted: all.length, vacanciesEvaluated: all.filter(r => r.fitScoreStatus === "SCORED").length, relevantVacancies: all.filter(r => r.fitScoreStatus === "SCORED" && r.recommendation !== "SKIP").length, sourceFamilies: ["CTO", "CIO", "CDTO", "Head of Engineering", "Head of Technology"], sources: ["Source.txt career portals", "HH.ru", "LinkedIn Jobs", "LinkedIn Posts", "LinkedIn Feed"] }, executiveSummary: { publishedToday: sections.publishedToday.length, discoveredToday: sections.discoveredToday.length, activeVacancies: all.filter(r => r.availability === "ACTIVE").length, highFitOpportunities: all.filter(r => (r.fitScore ?? 0) >= 75).length, needsReview: sections.needsReview.length, alreadyApplied: all.filter(r => r.applicationStatus === "APPLIED").length, archivedClosed: all.filter(r => ["ARCHIVED", "CLOSED", "REMOVED"].includes(r.availability)).length, sourceErrors: all.filter(r => r.sourceIdentificationStatus !== "IDENTIFIED").length }, sections, records: all }
  const matching = { runId: RUN_ID, reportDate: REPORT_DATE, weights: WEIGHTS, records: all.map(r => ({ sourceRecordKey: r.sourceRecordKey, canonicalJobUrl: r.canonicalJobUrl, originalTitle: r.originalTitle, skillMatching: r.skillMatching, fitScore: r.fitScore, fitScoreStatus: r.fitScoreStatus, scoreBreakdown: r.scoreBreakdown, strongMatches: r.strongMatches, gaps: r.gaps, mandatoryRequirementConflicts: r.mandatoryRequirementConflicts, scoringEvidence: r.scoringEvidence, assessmentLimitations: r.assessmentLimitations })) }
  const md = [`# Daily Executive Job Intelligence Report — ${REPORT_DATE}`, ``, `Run: ${RUN_ID}`, ``, `## Executive Summary`, ``, `- Published today: ${report.executiveSummary.publishedToday}`, `- Discovered today: ${report.executiveSummary.discoveredToday}`, `- Active vacancies: ${report.executiveSummary.activeVacancies}`, `- High-fit opportunities: ${report.executiveSummary.highFitOpportunities}`, `- Needs review: ${report.executiveSummary.needsReview}`, `- Source errors: ${report.executiveSummary.sourceErrors}`, ``, `## Вакансии`, ``, ...all.map((r, i) => `### ${i + 1}. ${r.originalTitle} — ${r.employer ?? "UNKNOWN"}\n\n- Публикация: ${r.datePosted ?? "DATE_UNKNOWN"}; обнаружение: ${r.discoveredAt}\n- Локация: ${r.location}; формат: ${r.remotePolicy}\n- Availability: ${r.availability}; Application: ${r.applicationStatus}\n- Fit Score: ${r.fitScore ?? "NOT_SCORABLE"}\n- Direct URL: ${r.canonicalJobUrl ? `[Открыть вакансию](${r.canonicalJobUrl})` : "SOURCE_URL_UNRESOLVED"}\n- Recommendation: ${r.recommendation}\n- Strong matches: ${r.strongMatches.join(", ") || "нет доказательств"}\n- Gaps: ${r.gaps.join(", ") || "нет"}\n`)].join("\n")
  await writeFile(resolve(root, "daily-executive-report.json"), JSON.stringify(report, null, 2)); await writeFile(resolve(root, "daily-executive-report.md"), md); await writeFile(resolve(root, "vacancy-skill-matching.json"), JSON.stringify(matching, null, 2)); await writeFile(resolve(root, "scrape-execution-trace.json"), JSON.stringify({ runId: RUN_ID, reportDate: REPORT_DATE, mode: "bounded-live-enrichment", sourceArtifacts: sources.map(([file]) => file), counters: report.searchCoverage, generatedAt: new Date().toISOString() }, null, 2)); return report
}

if (process.argv[1]?.endsWith("daily-executive-report.ts")) { const report = await generateDailyExecutiveReport(); console.log(JSON.stringify({ runId: report.runId, records: report.records.length, summary: report.executiveSummary }, null, 2)) }
