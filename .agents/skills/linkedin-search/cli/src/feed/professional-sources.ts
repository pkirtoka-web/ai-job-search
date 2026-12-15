import type { ContractEvidence } from "./quality-gate.ts"
export type ProfessionalRelationshipType = "AUTHOR" | "JOB_POSTER" | "RECRUITER" | "HIRING_MANAGER" | "EMPLOYEE" | "REPOSTER" | "COMMENTER" | "REACTOR" | "UNKNOWN"
export interface ProfessionalSource { sourceKey: string; displayName: string | null; profileUrl: string | null; professionalRole: string | null; statedOrganization: string | null; relationshipTypes: ProfessionalRelationshipType[]; specialization: string | null; observedHiringActivity: string | null; evidenceIds: string[]; verificationStatus: "CONFIRMED" | "SELF_REPORTED" | "UNKNOWN"; lastCheckedAt: string }
export function sourceRepository(items: ProfessionalSource[], evidence: ContractEvidence[]): ProfessionalSource[] {
  const ids = new Set(evidence.map((e) => e.evidenceId))
  return items.map((item) => ({ ...item, evidenceIds: item.evidenceIds.filter((id) => ids.has(id)) }))
}
