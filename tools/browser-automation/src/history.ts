import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import type { ApplicationStatus, UnifiedVacancy } from "./model.ts"

export type ApplicationHistory = { status: "AVAILABLE" | "APPLICATION_HISTORY_UNAVAILABLE"; records: Array<{ source?: string; vacancyId?: string; canonicalUrl?: string; title?: string; employer?: string; applicationDate?: string; applicationStatus?: ApplicationStatus; applicationStatusEvidence?: string }> }
export async function loadLocalApplicationHistory(path = resolve(process.cwd().endsWith("browser-automation") ? resolve(process.cwd(), "..", "..") : process.cwd(), "job_search_tracker.csv")): Promise<ApplicationHistory> {
  try {
    const raw = await readFile(path, "utf8")
    const lines = raw.split(/\r?\n/).filter(Boolean)
    if (lines.length < 2) return { status: "AVAILABLE", records: [] }
    const headers = lines[0].split(",").map(v => v.trim())
    const records = lines.slice(1).map(line => { const cells = line.split(","); const row: any = {}; headers.forEach((h, i) => row[h] = cells[i]?.trim()); const applicationStatus: ApplicationStatus = row.status ? "APPLIED" : "UNKNOWN"; return { source: row.channel, title: row.role, employer: row.company, applicationDate: row.date, applicationStatus, applicationStatusEvidence: "local tracker row" } })
    return { status: "AVAILABLE", records }
  } catch { return { status: "APPLICATION_HISTORY_UNAVAILABLE", records: [] } }
}
export function reconcileApplication(vacancy: UnifiedVacancy, history: ApplicationHistory): UnifiedVacancy {
  if (history.status !== "AVAILABLE") return { ...vacancy, applicationStatus: "APPLICATION_HISTORY_UNAVAILABLE" }
  const id=vacancy.canonicalUrl?.match(/(?:vacancy|jobs\/view)\/(\d+)/)?.[1] ?? (vacancy as any).externalVacancyId
  const match = history.records.find(row => (row.vacancyId && id && row.vacancyId===id && (row.source===vacancy.source || (vacancy.source==='linkedin' && row.canonicalUrl?.includes('linkedin.com/')) || (vacancy.source==='hh' && row.canonicalUrl?.includes('hh.ru/')))) || (row.canonicalUrl && row.canonicalUrl.replace(/\/$/,'') === vacancy.canonicalUrl?.replace(/\/$/,'')) || (!row.vacancyId && !row.canonicalUrl && row.title && row.employer && row.title.toLowerCase() === vacancy.title.toLowerCase() && row.employer.toLowerCase() === vacancy.company.name.toLowerCase()))
  return match ? { ...vacancy, applicationStatus: match.applicationStatus, applicationDate: match.applicationDate, applicationStatusCheckedAt: new Date().toISOString(), applicationStatusEvidence: match.applicationStatusEvidence } : { ...vacancy, applicationStatus: "UNKNOWN", applicationStatusCheckedAt: new Date().toISOString() }
}
