export const CONTENT_TYPES = [
  "DIRECT_HIRING", "EXECUTIVE_SEARCH", "CONFIDENTIAL_SEARCH", "REFERRAL",
  "REPOST", "TALENT_POOL", "SELF_PROMOTION", "ADVERTISEMENT",
  "ENGAGEMENT_BAIT", "SCAM_SUSPECTED", "CLOSED_VACANCY", "UNKNOWN",
] as const
export type ContentType = typeof CONTENT_TYPES[number]
export type DiscoveryChannel = "JOBS" | "POSTS_SEARCH" | "FEED" | "COMPANY_POSTS" | "EXECUTIVE_SEARCH_POSTS" | "REPOSTS_COMMENTS" | "REACTIONS"
export type VerificationStatus = "VERIFIED" | "LIKELY" | "UNCONFIRMED" | "CONFLICTED" | "REJECTED_RISK" | "NEEDS_REVIEW"

export interface Evidence { kind: string; sourceUrl?: string; observed: string; supports?: string[]; contradicts?: string[] }
export interface Author { authorKey: string; displayName?: string; profileUrl?: string; professionalRole?: string; company?: string; companyRelationship?: string; executiveSearchSpecialization?: string; verificationSignals: string[]; contradictorySignals: string[] }
export interface Company { companyKey: string; name: string; officialUrl?: string; careersUrl?: string; linkedinUrl?: string; evidence: Evidence[] }
export interface ProfessionalRelationship { authorKey: string; companyKey: string; relationship: string; evidence: Evidence[] }
export interface VerificationResult { status: VerificationStatus; trustScore: number; evidence: Evidence[]; riskFlags: string[]; checkedAt: string }
export type PublisherType = "PERSON" | "COMPANY" | "UNKNOWN"
export type SourceIdentificationStatus = "IDENTIFIED" | "SOURCE_UNIDENTIFIED"
export interface SourceIdentification { originalPostUrl: string | null; canonicalPostUrl: string | null; sourcePostId: string | null; authorFullName: string | null; authorProfileUrl: string | null; authorProfessionalRole: string | null; authorCompany: string | null; publisherType: PublisherType; companyPageUrl: string | null; jobUrl: string | null; publicationDate: string | null; rawPublicationTimestamp: string | null; discoveredAt: string; discoveryChannel: DiscoveryChannel; sourceIdentificationStatus: SourceIdentificationStatus }
export interface SourcePost { sourcePostId: string; originalPostUrl: string; discoveryChannel: DiscoveryChannel; firstSeenAt: string; publishedAt?: string; contentType: ContentType; text: string; authorKey?: string; evidence: Evidence[]; sourceIdentification?: SourceIdentification }
export interface Opportunity { opportunityKey: string; title: string; company?: string; location?: string; originalPostUrl?: string; sourcePostId?: string; sourcePostIds: string[]; sourceUrls: string[]; discoveryChannels: DiscoveryChannel[]; discoveryChannel: DiscoveryChannel; authorKeys?: string[]; companyKeys?: string[]; firstSeenAt: string; publishedAt?: string; contentType: ContentType; relatedVacancyKeys: string[]; trustScore: number; verificationStatus: VerificationStatus; riskFlags: string[]; evidence: Evidence[]; sourceIdentification?: SourceIdentification; scoreBreakdown?: { vacancyConfirmation: number; authorRelationship: number; companyConfirmation: number; contentSpecificity: number; freshness: number; total: number }; evidenceIds?: string[]; statuses?: Record<string, string> }

export interface OpportunityInput { vacancyConfirmation?: number; authorRelationship?: number; companyConfirmation?: number; contentSpecificity?: number; freshness?: number; riskFlags?: string[] }
export const CRITICAL_RISK_FLAGS = ["PAYMENT_REQUEST", "CREDENTIAL_REQUEST", "IMPERSONATION", "MALWARE_LINK"] as const
export function scoreTrust(input: OpportunityInput): number {
  const parts = [input.vacancyConfirmation, input.authorRelationship, input.companyConfirmation, input.contentSpecificity, input.freshness]
  const weights = [35, 25, 20, 10, 10]
  const score = parts.reduce((sum: number, value, i) => { const weight = weights[i] ?? 0; return sum + Math.max(0, Math.min(weight, value ?? 0)) }, 0)
  return input.riskFlags?.some((f) => CRITICAL_RISK_FLAGS.includes(f as typeof CRITICAL_RISK_FLAGS[number])) ? 0 : score
}
export function verificationStatus(score: number, evidence: Evidence[], riskFlags: string[]): VerificationStatus {
  if (riskFlags.some((f) => CRITICAL_RISK_FLAGS.includes(f as typeof CRITICAL_RISK_FLAGS[number]))) return "REJECTED_RISK"
  if (evidence.some((e) => ["OFFICIAL_COMPANY_CAREERS", "OFFICIAL_LINKEDIN_JOB", "EMPLOYER_POST", "AGENCY_SITE"].includes(e.kind) && !!e.sourceUrl && e.supports?.includes("opportunity"))) return "VERIFIED"
  if (score >= 70) return "LIKELY"
  if (riskFlags.length || score < 35) return "NEEDS_REVIEW"
  return "UNCONFIRMED"
}

const patterns: Array<[ContentType, RegExp]> = [
  ["SCAM_SUSPECTED", /pay\s*(a fee|money)|send (your )?(password|otp|crypto)|guaranteed job|telegram only|whatsapp only/i],
  ["CONFIDENTIAL_SEARCH", /confidential|discreet|undisclosed|name withheld/i],
  ["EXECUTIVE_SEARCH", /executive search|retained search|headhunt|search consultant|mandate/i],
  ["REFERRAL", /referral|refer someone|know a great|my network/i],
  ["TALENT_POOL", /talent pool|build our pipeline|future opportunities/i],
  ["ADVERTISEMENT", /course|coaching|webinar|book a call|paid service|sponsor(ed)?/i],
  ["ENGAGEMENT_BAIT", /comment ["']?(interested|yes)|like and share|tag someone/i],
  ["SELF_PROMOTION", /open to (new )?opportunities|available for (cto|cio|executive)|looking for my next/i],
]
export function classifyPost(text: string, hasVacancyLink = false): ContentType {
  if (/\b(stale|closed|filled|no longer accepting|closing date passed)\b/i.test(text)) return "CLOSED_VACANCY"
  for (const [type, pattern] of patterns) if (pattern.test(text)) return type
  if (hasVacancyLink || /\b(hiring|we('re| are) hiring|apply now|open role|vacancy|position available)\b/i.test(text)) return "DIRECT_HIRING"
  if (/repost(ed)?|shared from/i.test(text)) return "REPOST"
  return "UNKNOWN"
}

export function opportunityKey(title: string, company?: string, location?: string): string {
  return [title, company ?? "", location ?? ""].map((v) => v.trim().toLowerCase().replace(/\s+/g, " ")).join("|")
}
export function canonicalizeSourceUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  try {
    const u = new URL(raw)
    ;["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "trackingId", "trk", "rcm"].forEach((k) => u.searchParams.delete(k))
    u.hash = ""
    return u.toString().replace(/\?$/, "").replace(/\/$/, "")
  } catch { return null }
}
export function mergeOpportunities(items: Opportunity[]): Opportunity[] {
  const merged = new Map<string, Opportunity>()
  for (const item of items) {
    const key = item.opportunityKey
    const existing = merged.get(key)
    if (!existing) merged.set(key, { ...item, relatedVacancyKeys: [...new Set(item.relatedVacancyKeys)] })
    else { existing.relatedVacancyKeys = [...new Set([...(existing.relatedVacancyKeys ?? []), ...(item.relatedVacancyKeys ?? [])])]; existing.sourcePostIds = [...new Set([...(existing.sourcePostIds ?? (existing.sourcePostId ? [existing.sourcePostId] : [])), ...(item.sourcePostIds ?? (item.sourcePostId ? [item.sourcePostId] : []))])]; existing.sourceUrls = [...new Set([...(existing.sourceUrls ?? (existing.originalPostUrl ? [existing.originalPostUrl] : [])), ...(item.sourceUrls ?? (item.originalPostUrl ? [item.originalPostUrl] : []))])]; existing.discoveryChannels = [...new Set([...(existing.discoveryChannels ?? (existing.discoveryChannel ? [existing.discoveryChannel] : [])), ...(item.discoveryChannels ?? (item.discoveryChannel ? [item.discoveryChannel] : []))])]; existing.authorKeys = [...new Set([...(existing.authorKeys ?? []), ...(item.authorKeys ?? [])])]; existing.companyKeys = [...new Set([...(existing.companyKeys ?? []), ...(item.companyKeys ?? [])])]; existing.evidence.push(...(item.evidence ?? []).filter((e) => !existing.evidence.some((x) => x.kind === e.kind && x.sourceUrl === e.sourceUrl && x.observed === e.observed))); existing.riskFlags = [...new Set([...(existing.riskFlags ?? []), ...(item.riskFlags ?? [])])]; existing.trustScore = Math.max(existing.trustScore, item.trustScore); if (existing.verificationStatus !== "VERIFIED") existing.verificationStatus = item.verificationStatus }
  }
  return [...merged.values()]
}
