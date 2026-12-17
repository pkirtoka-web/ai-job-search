export type BrowserSource = "hh" | "linkedin" | "career"

export type BrowserState =
  | "READY" | "NAVIGATING" | "EXTRACTING" | "PAUSED_FOR_USER"
  | "CAPTCHA_DETECTED" | "ACCESS_DENIED" | "RATE_LIMITED" | "FAILED"
  | "COMPLETED"

export type Provenance = {
  source: BrowserSource
  url: string
  method: string
  selector?: string
  evidence?: string
  capturedAt: string
}

export type UnifiedVacancy = {
  source: BrowserSource
  sourceId?: string
  canonicalUrl: string
  title: string
  company: { name: string; url?: string }
  locations: string[]
  description: string
  descriptionText: string
  descriptionHtml?: string
  salary?: { raw: string; min?: number; max?: number; currency?: string; period?: string }
  remotePolicy?: "remote" | "hybrid" | "onsite" | "unknown"
  experience?: string
  seniority?: string
  function?: string
  jobFunction?: string
  industry?: string
  technicalSkills?: string[]
  managementSkills?: string[]
  languages?: string[]
  languageRequirements?: Array<{ language: string; required: boolean; level?: string }>
  requiredExperience?: string
  mandatoryRequirements?: string[]
  preferredRequirements?: string[]
  functionalRelevance?: RelevanceState
  employmentType?: string
  datePosted?: string
  skills: string[]
  provenance: Record<string, Provenance>
  warnings: string[]
  relevance?: RelevanceState
  originalUrl?: string
  resolvedUrl?: string
  vacancyKey?: string
  vacancyAvailabilityStatus?: VacancyAvailabilityStatus
  availabilityCheckedAt?: string
  archivedAt?: string
  availabilityEvidence?: string
  availabilitySourceUrl?: string
  availabilityCheckError?: string
  applicationStatus?: ApplicationStatus
  applicationDate?: string
  applicationStatusCheckedAt?: string
  applicationStatusEvidence?: string
  fitScore?: number | null
  fitScoreStatus?: "SCORED" | "NOT_SCORABLE"
}

export type VacancyAvailabilityStatus = "ACTIVE" | "ARCHIVED" | "CLOSED" | "REMOVED" | "UNKNOWN" | "BLOCKED"
export type ApplicationStatus = "SAVED" | "NOT_APPLIED" | "APPLIED" | "REJECTED" | "IN_PROCESS" | "UNKNOWN" | "APPLICATION_HISTORY_UNAVAILABLE"

export type SearchRequest = {
  onDiscovered?: (record: UnifiedVacancy) => void | Promise<void>
  maxSearchPages?: number
  maxSavedCards?: number
  query: string
  location?: string
  linkedinLocations?: readonly import("./linkedin-geography.ts").LinkedInLocation[]
  filters?: Record<string, string | string[] | number | boolean>
  maxPages?: number
  maxCards?: number
  maxDetails?: number
}

export type RelevanceState = "MATCH" | "POSSIBLE_MATCH" | "REJECTED" | "UNKNOWN"
export type FieldProvenance = { source: BrowserSource; sourceUrl: string; method: string; evidence?: string; capturedAt: string }
export type SearchObservability = { searchQuery: string; pagesVisited: number; cardsFound: number; sponsoredExcluded: number; duplicatesExcluded: number; irrelevantExcluded: number; detailsVisited: number; vacanciesReturned: number; validationErrors: number; durationMs: number; locations?: Array<{requestedLocation:string;status:string;pages:number;error?:string}> }
