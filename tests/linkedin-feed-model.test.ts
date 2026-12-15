import { describe, expect, test } from "bun:test"
import { classifyPost, mergeOpportunities, scoreTrust, verificationStatus, type Opportunity } from "../.agents/skills/linkedin-search/cli/src/feed/model.ts"
import { buildRun } from "../.agents/skills/linkedin-search/cli/src/feed/workflow.ts"
describe("LinkedIn feed trust model", () => {
  test("classifies evidence-based post types", () => {
    expect(classifyPost("We are hiring a CTO. Apply now", true)).toBe("DIRECT_HIRING")
    expect(classifyPost("Confidential retained executive search", false)).toBe("CONFIDENTIAL_SEARCH")
    expect(classifyPost("Pay a fee and send your OTP", false)).toBe("SCAM_SUSPECTED")
    expect(classifyPost("Join my paid coaching webinar", false)).toBe("ADVERTISEMENT")
  })
  test("weights supplied evidence and blocks critical risks", () => {
    expect(scoreTrust({ vacancyConfirmation: 35, authorRelationship: 25, companyConfirmation: 20, contentSpecificity: 10, freshness: 10 })).toBe(100)
    expect(scoreTrust({ vacancyConfirmation: 35, riskFlags: ["PAYMENT_REQUEST"] })).toBe(0)
    expect(verificationStatus(100, [{ kind: "OFFICIAL_LINKEDIN_JOB", sourceUrl: "https://linkedin.com/jobs/view/1", observed: "official job", supports: ["opportunity"] }], [])).toBe("VERIFIED")
  })
  test("merges duplicate discovery without fabricating vacancy ids", () => {
    const base: Opportunity = { opportunityKey: "cto|acme|remote", title: "CTO", company: "Acme", location: "Remote", originalPostUrl: "https://x/1", sourcePostId: "p1", sourcePostIds: ["p1"], sourceUrls: ["https://x/1"], discoveryChannels: ["FEED"], discoveryChannel: "FEED", firstSeenAt: "2026-12-10", contentType: "DIRECT_HIRING", relatedVacancyKeys: [], trustScore: 30, verificationStatus: "UNCONFIRMED", riskFlags: [], evidence: [] }
    const merged = mergeOpportunities([base, { ...base, discoveryChannel: "JOBS", relatedVacancyKeys: ["job:123"] }])
    expect(merged).toHaveLength(1); expect(merged[0].relatedVacancyKeys).toEqual(["job:123"])
  })
  test("derives consistent counters from normalized observations", () => {
    const base = { sourcePostId: "p1", originalPostUrl: "https://linkedin.test/p1", discoveryChannel: "POSTS_SEARCH" as const, firstSeenAt: "2026-12-10", text: "We are hiring a CTO", authorKey: "a1", hasVacancyLink: true, evidence: [{ kind: "OFFICIAL_LINKEDIN_JOB", sourceUrl: "https://linkedin.com/jobs/view/1", observed: "job card", supports: ["opportunity"] }] }
    const run = buildRun([{ post: base, title: "CTO", company: "Acme", location: "Europe", vacancyKey: "job:1", scoring: { vacancyConfirmation: 35, authorRelationship: 10, companyConfirmation: 10, contentSpecificity: 10, freshness: 10 } }, { post: { ...base, sourcePostId: "p2", originalPostUrl: "https://linkedin.test/p2", discoveryChannel: "JOBS" }, title: "CTO", company: "Acme", location: "Europe", vacancyKey: "job:1", scoring: { vacancyConfirmation: 35 } }], "2026-12-10")
    expect(run.summary.processedPublications).toBe(2); expect(run.summary.targetOpportunities).toBe(2); expect(run.summary.uniqueFeedOpportunities).toBe(1); expect(run.summary.duplicates).toBe(1); expect(run.summary.confirmedVacancies).toBe(1)
  })
  test("covers the twelve acceptance scenarios without false exclusion", () => {
    const cases = [
      ["CEO hiring a CTO", "DIRECT_HIRING"], ["retained executive search mandate", "EXECUTIVE_SEARCH"], ["confidential search for Group CTO", "CONFIDENTIAL_SEARCH"], ["join my paid coaching webinar", "ADVERTISEMENT"], ["popular post with no role", "UNKNOWN"], ["pay a fee to apply", "SCAM_SUSPECTED"], ["we are hiring, no badge", "DIRECT_HIRING"], ["CEO reaction only", "UNKNOWN"], ["reposted: we are hiring", "DIRECT_HIRING"], ["Open to new opportunities as CTO", "SELF_PROMOTION"], ["stale vacancy", "CLOSED_VACANCY"], ["insufficient evidence", "UNKNOWN"],
    ] as const
    for (const [text, expected] of cases) expect(classifyPost(text, false)).toBe(expected)
    expect(verificationStatus(80, [], [])).not.toBe("VERIFIED")
  })
})
