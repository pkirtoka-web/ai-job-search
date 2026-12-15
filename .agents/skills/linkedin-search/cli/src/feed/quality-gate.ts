import type { Opportunity, SourcePost, Author, Company, ProfessionalRelationship, VerificationResult, Evidence } from "./model.ts"

export type EvidenceSourceType = "LINKEDIN_POST" | "LINKEDIN_JOB" | "COMPANY_CAREERS" | "COMPANY_SITE" | "AGENCY_SITE" | "PROFILE" | "COMMENT" | "REPOST" | "REACTION" | "UNKNOWN"
export type EvidenceSupport = "SUPPORTS" | "CONTRADICTS" | "UNKNOWN"
export interface ContractEvidence { evidenceId: string; claim: string; observedValue: string | null; sourceUrl: string | null; sourceType: EvidenceSourceType; observedAt: string; evidenceExcerpt: string | null; independenceLevel: "PRIMARY" | "INDEPENDENT" | "SELF_REPORTED" | "SOCIAL_SIGNAL" | "UNKNOWN"; supportsOrContradicts: EvidenceSupport }
export interface ScoreBreakdown { vacancyConfirmation: number; authorRelationship: number; companyConfirmation: number; contentSpecificity: number; freshness: number; total: number }
export interface VerificationStatuses { sourceStatus: string; authorAffiliationStatus: string; hiringMandateStatus: string; vacancyExistenceStatus: string; vacancyFreshnessStatus: string; riskStatus: string; finalVerificationStatus: string }
export interface VerifiedOpportunity extends Opportunity { scoreBreakdown: ScoreBreakdown; evidenceIds: string[]; statuses: Record<string, string> }
export interface QualityGateResult { status: "PASS" | "FAIL"; errors: string[]; warnings: string[]; checkedAt: string }
export interface PhaseGateResults { structuralIntegrity: "PASS" | "FAIL"; semanticIntegrity: "PASS" | "FAIL" | "NOT_TESTED"; functionalAcceptance: "PASS" | "FAIL" | "NOT_TESTED"; errors: string[]; warnings: string[]; checkedAt: string }
export function phaseGateResults(structural: QualityGateResult, semantic: "PASS" | "FAIL" | "NOT_TESTED", functional: "PASS" | "FAIL" | "NOT_TESTED", checkedAt: string): PhaseGateResults { return { structuralIntegrity: structural.status, semanticIntegrity: semantic, functionalAcceptance: functional, errors: structural.errors, warnings: structural.warnings, checkedAt } }

export function makeEvidence(input: Omit<ContractEvidence, "evidenceId"> & { evidenceId?: string }): ContractEvidence {
  return { ...input, evidenceId: input.evidenceId ?? `e-${crypto.randomUUID()}` }
}
export function gateResult(sourcePosts: SourcePost[], opportunities: VerifiedOpportunity[], evidence: ContractEvidence[], authors: Author[], companies: Company[], relationships: ProfessionalRelationship[], verifications: VerificationResult[], checkedAt: string): QualityGateResult {
  const errors: string[] = []; const warnings: string[] = []; const ids = new Set(evidence.map((e) => e.evidenceId)); const authorKeys = new Set(authors.map((a) => a.authorKey)); const companyKeys = new Set(companies.map((c) => c.companyKey))
  for (const o of opportunities) {
    const si = o.sourceIdentification
    if (!si || si.sourceIdentificationStatus !== "IDENTIFIED") errors.push(`${o.opportunityKey}: source identification missing or unidentified`)
    if (si && o.discoveryChannel === "JOBS" && !si.jobUrl) errors.push(`${o.opportunityKey}: Jobs record requires direct jobUrl`)
    if (si && si.authorFullName && !si.authorProfileUrl && !si.originalPostUrl) warnings.push(`${o.opportunityKey}: author name present without profile URL; original post is the fallback source`)
    const evidenceIds = o.evidenceIds ?? []
    const linked = evidenceIds.map((id) => evidence.find((e) => e.evidenceId === id)).filter(Boolean) as ContractEvidence[]
    if (evidenceIds.some((id) => !ids.has(id))) errors.push(`${o.opportunityKey}: references missing evidenceId`)
    if (o.verificationStatus === "VERIFIED" && (evidenceIds.length === 0 || o.statuses?.vacancyFreshnessStatus === "CLOSED_OR_STALE" || !linked.some((e) => ["LINKEDIN_JOB", "COMPANY_CAREERS", "COMPANY_SITE", "AGENCY_SITE"].includes(e.sourceType) && e.sourceUrl && e.independenceLevel === "PRIMARY" && e.supportsOrContradicts === "SUPPORTS"))) errors.push(`${o.opportunityKey}: VERIFIED without direct current primary evidence`)
    if (!o.scoreBreakdown) errors.push(`${o.opportunityKey}: missing scoreBreakdown`)
    else if (o.trustScore !== o.scoreBreakdown.total) errors.push(`${o.opportunityKey}: trustScore differs from scoreBreakdown.total`)
    if (o.authorKeys?.some((k) => !authorKeys.has(k))) errors.push(`${o.opportunityKey}: unknown author key`)
    if (o.companyKeys?.some((k) => !companyKeys.has(k))) errors.push(`${o.opportunityKey}: unknown company key`)
    if (evidenceIds.some((id) => evidence.find((e) => e.evidenceId === id)?.sourceType === "REACTION") && o.verificationStatus === "VERIFIED") errors.push(`${o.opportunityKey}: reaction cannot verify vacancy`)
  }
  for (const p of sourcePosts) if (!p.sourceIdentification || p.sourceIdentification.sourceIdentificationStatus !== "IDENTIFIED") errors.push(`${p.sourcePostId}: SOURCE_UNIDENTIFIED cannot enter main results`)
  if (verifications.length !== opportunities.length) errors.push("verificationResults count differs from opportunities")
  const postEvidenceIds = sourcePosts.flatMap((p) => ((p as SourcePost & { evidenceIds?: string[] }).evidenceIds ?? [])); if (postEvidenceIds.some((id) => !ids.has(id))) errors.push("sourcePost references missing evidenceId")
  if (new Set(opportunities.map((o) => o.opportunityKey)).size !== opportunities.length) errors.push("duplicate opportunity keys remain after merge")
  for (const e of evidence) { if (!e.evidenceId || !e.claim || !e.sourceType || !e.observedAt || !e.supportsOrContradicts) errors.push(`incomplete evidence contract: ${e.evidenceId}`); if (e.sourceType !== "LINKEDIN_POST" && e.sourceType !== "UNKNOWN" && !e.sourceUrl) warnings.push(`evidence without URL: ${e.evidenceId}`) }
  if (sourcePosts.length !== opportunities.length) warnings.push("sourcePosts do not cover every normalized opportunity")
  if (sourcePosts.length < opportunities.length) warnings.push("fewer source posts than opportunities; confidential or job-only records may be present")
  if (relationships.some((r) => !authorKeys.has(r.authorKey) || !companyKeys.has(r.companyKey))) errors.push("professional relationship references unknown entity")
  return { status: errors.length ? "FAIL" : "PASS", errors, warnings, checkedAt }
}
