import { BrowserManager, BrowserAutomationError } from "./browser-manager.ts"
import { HhBrowserAdapter, LinkedInBrowserAdapter } from "./adapters.ts"
import type { SearchRequest, UnifiedVacancy } from "./model.ts"
import { reconcileApplication, type ApplicationHistory } from "./history.ts"

export type ProcessingResult = "ADMITTED" | "EXCLUDED" | "DUPLICATE" | "QUARANTINED" | "FAILED"
export type Channel = "HH" | "LINKEDIN_JOBS" | "LINKEDIN_POSTS" | "LINKEDIN_FEED"
export type OrchestratorRecord = UnifiedVacancy & {
  discoveryChannel: Channel
  browserProvider: string
  retrievalMechanism: string
  processingResult: ProcessingResult
  reasonCode?: string
  processingExplanation?: string
  trustScore?: number
  verificationStatus?: string
  vacancyFreshnessStatus?: string
  authorFullName?: string | null
  authorProfileUrl?: string | null
  originalPostUrl?: string | null
  sourceIdentificationStatus: "IDENTIFIED" | "SOURCE_UNIDENTIFIED"
  evidence: Array<{ evidenceId?: string; claim: string; sourceUrl: string; ruleId?: string }>
  riskFlags: string[]
}

export type UnifiedSearchConfig = SearchRequest & { query: string; queries?: string[]; channels?: Channel[]; rawCommand?: string; resolvedCommand?: string; configurationSources?: string[]; appliedOverrides?: string[]; entryPoint?: string }

function toRecord(vacancy: UnifiedVacancy, channel: Channel): OrchestratorRecord {
  const sourceUrl = vacancy.canonicalUrl
  const availabilityBlocked = vacancy.vacancyAvailabilityStatus && vacancy.vacancyAvailabilityStatus !== "ACTIVE"
  const applicationBlocked = vacancy.applicationStatus !== "NOT_APPLIED"
  const processingResult = availabilityBlocked ? "QUARANTINED" : vacancy.applicationStatus === "APPLIED" || vacancy.applicationStatus === "REJECTED" ? "EXCLUDED" : applicationBlocked ? "QUARANTINED" : vacancy.relevance === "REJECTED" ? "EXCLUDED" : "ADMITTED"
  const reasonCode = availabilityBlocked ? vacancy.vacancyAvailabilityStatus : vacancy.applicationStatus === "APPLIED" ? "ALREADY_APPLIED" : vacancy.applicationStatus === "REJECTED" ? "APPLICATION_REJECTED" : vacancy.applicationStatus === "UNKNOWN" ? "APPLICATION_STATUS_UNKNOWN" : vacancy.applicationStatus === "APPLICATION_HISTORY_UNAVAILABLE" ? "APPLICATION_STATUS_UNKNOWN" : vacancy.applicationStatus === "IN_PROCESS" ? "APPLICATION_STATUS_UNKNOWN" : vacancy.relevance === "REJECTED" ? "IRRELEVANT" : undefined
  return {
    ...vacancy,
    discoveryChannel: channel,
    browserProvider: "ExistingSessionProvider",
    retrievalMechanism: channel === "HH" ? "BrowserManager/HhBrowserAdapter" : "BrowserManager/LinkedInBrowserAdapter",
    processingResult,
    reasonCode,
    processingExplanation: availabilityBlocked ? `Availability status ${vacancy.vacancyAvailabilityStatus}` : applicationBlocked ? `Application status ${vacancy.applicationStatus ?? "UNKNOWN"}; requires review` : vacancy.relevance === "REJECTED" ? "Role taxonomy rejected the title" : "Passed source, application and role gates",
    sourceIdentificationStatus: sourceUrl ? "IDENTIFIED" : "SOURCE_UNIDENTIFIED",
    evidence: sourceUrl ? [{ claim: "direct vacancy source", sourceUrl }] : [],
    riskFlags: [],
  }
}

/** Process records already collected by the interactive Chrome DevTools MCP.
 * This deliberately performs no navigation and reuses the same gates as the
 * browser adapters.
 */
export function processCollectedRecords(records: Array<{ vacancy: UnifiedVacancy; channel: Channel }>, history?: ApplicationHistory): { records: OrchestratorRecord[]; invariant: { discovered: number; admitted: number; excluded: number; duplicates: number; quarantined: number; failed: number } } {
  const processed = records.map(({ vacancy, channel }) => toRecord(history ? reconcileApplication(vacancy, history) : vacancy, channel))
  const seen = new Map<string, OrchestratorRecord>()
  let duplicates = 0
  const reconciled = processed.map(record => {
    const key = record.canonicalUrl || `${record.company.name}|${record.title}|${record.locations.join("|")}`.toLowerCase()
    if (seen.has(key)) {
      duplicates++
      return { ...record, processingResult: "DUPLICATE" as const, reasonCode: "DUPLICATE", processingExplanation: `Duplicate of ${seen.get(key)!.canonicalUrl}` }
    }
    seen.set(key, record)
    return record
  })
  return { records: reconciled, invariant: { discovered: reconciled.length, admitted: reconciled.filter(r => r.processingResult === "ADMITTED").length, excluded: reconciled.filter(r => r.processingResult === "EXCLUDED").length, duplicates, quarantined: reconciled.filter(r => r.processingResult === "QUARANTINED").length, failed: reconciled.filter(r => r.processingResult === "FAILED").length } }
}

export async function runUnifiedSearch(config: UnifiedSearchConfig, manager = new BrowserManager(), history?: ApplicationHistory): Promise<{ records: OrchestratorRecord[]; channels: Record<Channel, { status: string; count: number; error?: string; locations?: NonNullable<import("./model.ts").SearchObservability["locations"]> }>; channelErrors: Array<{ channel: Channel; error: string; status: string }>; invariant: { discovered: number; admitted: number; excluded: number; duplicates: number; quarantined: number; failed: number } }> {
  const channels: Record<Channel, { status: string; count: number; error?: string; locations?: NonNullable<import("./model.ts").SearchObservability["locations"]> }> = {
    HH: { status: "NOT_RUN", count: 0 }, LINKEDIN_JOBS: { status: "NOT_RUN", count: 0 }, LINKEDIN_POSTS: { status: "NOT_AVAILABLE", count: 0, error: "No Posts adapter exposed by Browser Provider" }, LINKEDIN_FEED: { status: "NOT_AVAILABLE", count: 0, error: "No Feed adapter exposed by Browser Provider" },
  }
  const records: OrchestratorRecord[] = []
  const channelErrors: Array<{ channel: Channel; error: string; status: string }> = []
  const requested = config.channels ?? ["HH", "LINKEDIN_JOBS"]
  for (const channel of requested) {
    try {
      const queries = config.queries?.length ? config.queries : [config.query]
      for (const query of queries) {
        const request = { ...config, query }
        if (channel === "HH") { const a = new HhBrowserAdapter({ manager }); const values = await a.search(request); records.push(...values.map(v => toRecord(history ? reconcileApplication(v, history) : v, "HH"))); channels.HH = { status: "PASS", count: (channels.HH.count ?? 0) + values.length } }
        else if (channel === "LINKEDIN_JOBS") { const a = new LinkedInBrowserAdapter({ manager })
          const values = await a.search(request)
          records.push(...values.map(v => toRecord(history ? reconcileApplication(v, history) : v, "LINKEDIN_JOBS")))
          const locations = a.lastObservability?.locations ?? []
          const problems = locations.filter(l => l.error)
          const status = problems.length ? locations.some(l=>l.pages>0) ? "PARTIAL" : "SOURCE_UNAVAILABLE" : "PASS"
          channels.LINKEDIN_JOBS = { status, count: (channels.LINKEDIN_JOBS.count ?? 0) + values.length, locations }
          if(problems.length)channelErrors.push({channel,status,error:problems.map(l=>l.requestedLocation+": "+l.error).join("; ")}) }
      }
    } catch (error) { const status = error instanceof BrowserAutomationError ? error.state : "FAILED"; const message = error instanceof Error ? error.message : String(error); channels[channel] = { status, count: channels[channel].count, error: message }; channelErrors.push({ channel, status, error: message }) }
  }
  const seen = new Map<string, OrchestratorRecord>(); let duplicates = 0
  const reconciled: OrchestratorRecord[] = records.map(record => { if (record.processingResult === "FAILED") return record; const key = record.canonicalUrl || `${record.company.name}|${record.title}|${record.locations.join("|")}`.toLowerCase(); if (seen.has(key)) { duplicates++; return { ...record, processingResult: "DUPLICATE" as const, reasonCode: "CANONICAL_MATCH", processingExplanation: `Duplicate of ${seen.get(key)!.canonicalUrl}` } }; seen.set(key, record); return record })
  const invariant = { discovered: reconciled.length, admitted: reconciled.filter(r => r.processingResult === "ADMITTED").length, excluded: reconciled.filter(r => r.processingResult === "EXCLUDED").length, duplicates, quarantined: reconciled.filter(r => r.processingResult === "QUARANTINED").length, failed: reconciled.filter(r => r.processingResult === "FAILED").length }
  return { records: reconciled, channels, channelErrors, invariant }
}
