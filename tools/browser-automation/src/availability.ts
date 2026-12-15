import type { Page } from "playwright"
import type { BrowserSource, UnifiedVacancy, VacancyAvailabilityStatus } from "./model.ts"

const ARCHIVE_PATTERNS = [/в архиве с\s+(.{1,40}?20\d{2}(?:\s+года)?)/iu, /вакансия в архиве/iu, /в архиве/iu]
const CLOSED_PATTERNS = [/больше не принимает отклики/iu, /приём откликов заверш[её]н/iu, /no longer accepting applications/iu, /job closed/iu, /job unavailable/iu]
const REMOVED_PATTERNS = [/вакансия удалена/iu, /vacancy removed/iu, /страница не найдена/iu, /page not found/iu]
const BLOCKED_PATTERNS = [/captcha|robot check|access denied|unusual activity|too many requests/iu]

export function classifyAvailability(text: string, source: BrowserSource): { status: VacancyAvailabilityStatus; evidence: string; archivedAt?: string } {
  const normalized = text.replace(/\s+/g, " ").trim()
  if (BLOCKED_PATTERNS.some(p => p.test(normalized))) return { status: "BLOCKED", evidence: normalized.slice(0, 500) }
  const archived = ARCHIVE_PATTERNS.find(p => p.test(normalized))
  if (archived) {
    const match = normalized.match(ARCHIVE_PATTERNS[0])
    return { status: "ARCHIVED", evidence: normalized.slice(0, 500), archivedAt: match?.[1] }
  }
  if (CLOSED_PATTERNS.some(p => p.test(normalized))) return { status: "CLOSED", evidence: normalized.slice(0, 500) }
  if (REMOVED_PATTERNS.some(p => p.test(normalized))) return { status: "REMOVED", evidence: normalized.slice(0, 500) }
  if (source === "hh" && /откликнуться|отправить резюме|apply/iu.test(normalized)) return { status: "ACTIVE", evidence: normalized.slice(0, 500) }
  if (source === "linkedin" && /apply|easy apply|кандидат/iu.test(normalized)) return { status: "ACTIVE", evidence: normalized.slice(0, 500) }
  return { status: "UNKNOWN", evidence: normalized.slice(0, 500) }
}

export async function checkVacancyAvailability(page: Page, source: BrowserSource, url: string): Promise<Pick<UnifiedVacancy, "vacancyAvailabilityStatus" | "availabilityCheckedAt" | "archivedAt" | "availabilityEvidence" | "availabilitySourceUrl">> {
  const text = await page.locator("body").innerText().catch(() => "")
  const result = classifyAvailability(text, source)
  return { vacancyAvailabilityStatus: result.status, availabilityCheckedAt: new Date().toISOString(), archivedAt: result.archivedAt, availabilityEvidence: result.evidence, availabilitySourceUrl: url }
}

export const ACTIVE_AVAILABILITY: VacancyAvailabilityStatus[] = ["ACTIVE"]
