import { describe, expect, test } from "bun:test"
import { classifyPost, mergeOpportunities, scoreTrust, verificationStatus, type Opportunity } from "../src/feed/model.ts"

describe("LinkedIn feed trust model", () => {
  test("classifies evidence-based post types", () => {
    expect(classifyPost("We are hiring a CTO. Apply now", true)).toBe("DIRECT_HIRING")
    expect(classifyPost("Confidential retained executive search", false)).toBe("CONFIDENTIAL_SEARCH")
    expect(classifyPost("Pay a fee and send your OTP", false)).toBe("SCAM_SUSPECTED")
    expect(classifyPost("Join my paid coaching webinar", false)).toBe("ADVERTISEMENT")
  })
  test("weights only supplied evidence and blocks critical risks", () => {
    expect(scoreTrust({ vacancyConfirmation: 35, authorRelationship: 25, companyConfirmation: 20, contentSpecificity: 10, freshness: 10 })).toBe(100)
    expect(scoreTrust({ vacancyConfirmation: 35, riskFlags: ["PAYMENT_REQUEST"] })).toBe(0)
    expect(verificationStatus(100, [{ kind: "OFFICIAL_LINKEDIN_JOB", sourceUrl: "https://linkedin.com/jobs/view/1", observed: "official job", supports: ["opportunity"] }], [])).toBe("VERIFIED")
  })
  test("merges duplicate discovery without fabricating vacancy ids", () => {
    const base: Opportunity = { opportunityKey: "cto|acme|remote", title: "CTO", company: "Acme", location: "Remote", discoveryChannel: "FEED", firstSeenAt: "2026-12-10", contentType: "DIRECT_HIRING", relatedVacancyKeys: [], trustScore: 30, verificationStatus: "UNCONFIRMED", riskFlags: [], evidence: [] }
    const merged = mergeOpportunities([base, { ...base, discoveryChannel: "JOBS", relatedVacancyKeys: ["job:123"] }])
    expect(merged).toHaveLength(1); expect(merged[0].relatedVacancyKeys).toEqual(["job:123"])
  })
})
