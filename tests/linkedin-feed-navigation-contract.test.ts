import { describe, expect, test } from "bun:test"
import { sourceRepository } from "../.agents/skills/linkedin-search/cli/src/feed/professional-sources.ts"
import { phaseGateResults, type ContractEvidence } from "../.agents/skills/linkedin-search/cli/src/feed/quality-gate.ts"
describe("feed navigation and source contracts", () => {
  test("drops evidence ids not present in the repository evidence set", () => {
    const evidence: ContractEvidence[] = [{ evidenceId: "e1", claim: "role", observedValue: "recruiter", sourceUrl: "https://linkedin.com/in/a", sourceType: "PROFILE", observedAt: "2026-12-10", evidenceExcerpt: "headline", independenceLevel: "SELF_REPORTED", supportsOrContradicts: "SUPPORTS" }]
    expect(sourceRepository([{ sourceKey: "a", displayName: "A", profileUrl: "https://linkedin.com/in/a", professionalRole: "recruiter", statedOrganization: null, relationshipTypes: ["RECRUITER"], specialization: null, observedHiringActivity: null, evidenceIds: ["e1", "missing"], verificationStatus: "SELF_REPORTED", lastCheckedAt: "2026-12-10" }], evidence)[0].evidenceIds).toEqual(["e1"])
  })
  test("reports unexecuted live capabilities as NOT_TESTED", () => {
    const result = phaseGateResults({ status: "PASS", errors: [], warnings: [], checkedAt: "2026-12-10" }, "PASS", "NOT_TESTED", "2026-12-10")
    expect(result.functionalAcceptance).toBe("NOT_TESTED")
  })
})
