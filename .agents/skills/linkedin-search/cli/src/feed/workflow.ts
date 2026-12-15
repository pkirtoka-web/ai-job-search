import { canonicalizeSourceUrl, classifyPost, mergeOpportunities, opportunityKey, scoreTrust, verificationStatus, type Author, type Company, type DiscoveryChannel, type Evidence, type Opportunity, type SourcePost, type ProfessionalRelationship, type VerificationResult, type SourceIdentification } from "./model.ts"

export interface FeedObservation {
  post: Omit<SourcePost, "contentType" | "evidence"> & { hasVacancyLink?: boolean; evidence?: Evidence[] }
  title: string
  company?: string
  location?: string
  vacancyKey?: string
  jobUrl?: string
  author?: Author
  companyRecord?: Company
  scoring: { vacancyConfirmation?: number; authorRelationship?: number; companyConfirmation?: number; contentSpecificity?: number; freshness?: number }
  riskFlags?: string[]
}

export function normalizeObservation(observation: FeedObservation, now: string): { sourcePost: SourcePost; opportunity: Opportunity; author?: Author; company?: Company; relationship?: ProfessionalRelationship; verification: VerificationResult } {
  const contentType = classifyPost(observation.post.text, observation.post.hasVacancyLink)
  const evidence = [...(observation.post.evidence ?? []), ...(observation.companyRecord?.evidence ?? [])]
  const riskFlags = observation.riskFlags ?? (contentType === "SCAM_SUSPECTED" ? [/pay\s*(a fee|money)|send (your )?(password|otp|crypto)/i.test(observation.post.text) ? "PAYMENT_REQUEST" : "SCAM_LANGUAGE"] : [])
  const trustScore = scoreTrust({ ...observation.scoring, riskFlags })
  const scoreBreakdown = {
    vacancyConfirmation: Math.max(0, Math.min(35, observation.scoring.vacancyConfirmation ?? 0)),
    authorRelationship: Math.max(0, Math.min(25, observation.scoring.authorRelationship ?? 0)),
    companyConfirmation: Math.max(0, Math.min(20, observation.scoring.companyConfirmation ?? 0)),
    contentSpecificity: Math.max(0, Math.min(10, observation.scoring.contentSpecificity ?? 0)),
    freshness: Math.max(0, Math.min(10, observation.scoring.freshness ?? 0)),
    total: trustScore,
  }
  const status = verificationStatus(trustScore, evidence, riskFlags)
  const key = opportunityKey(observation.title, observation.company, observation.location)
  const sourceIdentification: SourceIdentification = {
    originalPostUrl: observation.post.originalPostUrl || null,
    canonicalPostUrl: canonicalizeSourceUrl(observation.post.originalPostUrl),
    sourcePostId: observation.post.sourcePostId || null,
    authorFullName: observation.author?.displayName ?? null,
    authorProfileUrl: observation.author?.profileUrl ?? null,
    authorProfessionalRole: observation.author?.professionalRole ?? null,
    authorCompany: observation.author?.company ?? observation.company ?? null,
    publisherType: observation.companyRecord ? "COMPANY" : observation.author ? "PERSON" : "UNKNOWN",
    companyPageUrl: observation.companyRecord?.linkedinUrl ?? null,
    jobUrl: observation.jobUrl ?? (observation.post.discoveryChannel === "JOBS" ? observation.post.originalPostUrl : null),
    publicationDate: observation.post.publishedAt ?? null,
    rawPublicationTimestamp: observation.post.publishedAt ?? null,
    discoveredAt: observation.post.firstSeenAt || now,
    discoveryChannel: observation.post.discoveryChannel,
    sourceIdentificationStatus: (observation.post.originalPostUrl || observation.jobUrl || observation.author?.displayName || observation.companyRecord?.name) ? "IDENTIFIED" : "SOURCE_UNIDENTIFIED",
  }
  return {
    sourcePost: { ...observation.post, contentType, evidence, sourceIdentification },
    opportunity: { opportunityKey: key, title: observation.title, company: observation.company, location: observation.location, originalPostUrl: observation.post.originalPostUrl, sourcePostId: observation.post.sourcePostId, sourcePostIds: [observation.post.sourcePostId], sourceUrls: [observation.post.originalPostUrl], discoveryChannels: [observation.post.discoveryChannel], discoveryChannel: observation.post.discoveryChannel, authorKeys: observation.author ? [observation.author.authorKey] : [], companyKeys: observation.companyRecord ? [observation.companyRecord.companyKey] : [], firstSeenAt: observation.post.firstSeenAt, publishedAt: observation.post.publishedAt, contentType, relatedVacancyKeys: observation.vacancyKey ? [observation.vacancyKey] : [], trustScore, verificationStatus: status, riskFlags, evidence, sourceIdentification, scoreBreakdown },
    author: observation.author, company: observation.companyRecord, relationship: observation.author?.company && observation.companyRecord ? { authorKey: observation.author.authorKey, companyKey: observation.companyRecord.companyKey, relationship: observation.author.companyRelationship ?? "stated", evidence } : undefined,
    verification: { status, trustScore, evidence, riskFlags, checkedAt: now },
  }
}

export interface RunSummary { processedPublications: number; targetOpportunities: number; uniqueFeedOpportunities: number; confirmedVacancies: number; advertisements: number; duplicates: number; suspiciousPublications: number; unconfirmedOpportunities: number; authorChecks: number; channels: Record<DiscoveryChannel, number>; }
export function summarizeRun(posts: SourcePost[], opportunities: Opportunity[], rawOpportunityCount = opportunities.length): RunSummary {
  const channels = {} as Record<DiscoveryChannel, number>
  for (const post of posts) channels[post.discoveryChannel] = (channels[post.discoveryChannel] ?? 0) + 1
  return {
    processedPublications: posts.length,
    targetOpportunities: rawOpportunityCount,
    uniqueFeedOpportunities: opportunities.length,
    confirmedVacancies: opportunities.filter((o) => o.verificationStatus === "VERIFIED").length,
    advertisements: opportunities.filter((o) => o.contentType === "ADVERTISEMENT").length,
    duplicates: Math.max(0, rawOpportunityCount - opportunities.length),
    suspiciousPublications: opportunities.filter((o) => o.contentType === "SCAM_SUSPECTED" || o.verificationStatus === "REJECTED_RISK").length,
    unconfirmedOpportunities: opportunities.filter((o) => ["UNCONFIRMED", "NEEDS_REVIEW", "CONFLICTED"].includes(o.verificationStatus)).length,
    authorChecks: new Set(posts.map((p) => p.authorKey).filter(Boolean)).size,
    channels,
  }
}

export function buildRun(observations: FeedObservation[], now: string) {
  const normalized = observations.map((o) => normalizeObservation(o, now))
  const opportunities = mergeOpportunities(normalized.map((n) => n.opportunity))
  return { sourcePosts: normalized.map((n) => n.sourcePost), opportunities, authors: normalized.flatMap((n) => n.author ? [n.author] : []), companies: normalized.flatMap((n) => n.company ? [n.company] : []), professionalRelationships: normalized.flatMap((n) => n.relationship ? [n.relationship] : []), verificationResults: normalized.map((n) => n.verification), summary: summarizeRun(normalized.map((n) => n.sourcePost), opportunities, normalized.length) }
}
