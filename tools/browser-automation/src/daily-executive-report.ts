import {contract} from './vacancy-contract.ts'
import {renderDailyChat} from './chat-report.ts'
import {sections,registryHtml} from './registry.ts'
import { existsSync, readFileSync } from "node:fs"
import { readFile, writeFile } from "node:fs/promises"
import { resolve } from "node:path"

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
function textOf(r: SourceRecord): string { return [r.title, r.originalTitle, r.employer, typeof r.company === "string" ? r.company : r.company?.name, r.descriptionText, r.descriptionRaw, r.description, r.requirements, ...(r.requiredSkills ?? []), ...(r.skills ?? [])].filter(Boolean).join(" ") }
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
export async function generateDailyExecutiveReport(root=process.cwd()){
 const input=await json(resolve(root,'unified-search-results.json'))
 if(!Array.isArray(input?.records))throw Error('A finalized unified search is required')
 const records=input.records.map((v:any)=>{
  const r=contract({...v,internalVacancyId:v.internalVacancyId||v.vacancyId,canonicalUrl:v.canonicalUrl||v.canonicalJobUrl||v.vacancyUrl,originalTitle:v.originalTitle||v.title,descriptionRaw:v.descriptionRaw||v.descriptionText})
  return r
 })
 const allChatPages=renderDailyChat(records,10,'Все вакансии')
 const groups=sections(records)
 const report={...input,records,sections:groups,allChatPages,executiveSummary:input.metrics||{totalDiscovered:records.length},searchCoverage:input.coverage,weights:WEIGHTS}
 const md=['# Вакансии',...allChatPages,...Object.entries(groups).map(([name,ids])=>'## '+name+' ('+ids.length+')\n'+ids.map(id=>records.findIndex((v:any)=>v.vacancyId===id)+1).join(', '))].join('\n\n')
 await writeFile(resolve(root,'daily-executive-report.json'),JSON.stringify(report,null,2))
 await writeFile(resolve(root,'daily-executive-report.md'),md)
 await writeFile(resolve(root,'daily-executive-report.html'),registryHtml(records))
 await writeFile(resolve(root,'vacancy-skill-matching.json'),JSON.stringify({runId:report.runId,reportDate:input.startedAt,weights:WEIGHTS,records:records.map((r:any)=>({sourceRecordKey:r.vacancyId,canonicalJobUrl:r.canonicalUrl,skillMatching:r.skillMatching,fitScore:r.fitScore}))},null,2))
 await writeFile(resolve(root,'scrape-execution-trace.json'),JSON.stringify({runId:report.runId,counters:report.metrics,coverage:report.coverage,generatedAt:new Date().toISOString()}))
 return report
}
if (process.argv[1]?.endsWith("daily-executive-report.ts")) { const report = await generateDailyExecutiveReport(); console.log(JSON.stringify({ runId: report.runId, records: report.records.length, summary: report.executiveSummary }, null, 2)) }
