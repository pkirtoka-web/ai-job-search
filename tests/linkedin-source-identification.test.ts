import { describe, expect, test } from "bun:test"
import { buildRun } from "../.agents/skills/linkedin-search/cli/src/feed/workflow.ts"
import { gateResult } from "../.agents/skills/linkedin-search/cli/src/feed/quality-gate.ts"
import { canonicalizeSourceUrl } from "../.agents/skills/linkedin-search/cli/src/feed/model.ts"

describe("mandatory source identification", () => {
  test("persists source attributes for a post", () => {
    const run = buildRun([{ post: { sourcePostId: "p1", originalPostUrl: "https://linkedin.com/posts/p1", discoveryChannel: "POSTS_SEARCH", firstSeenAt: "2026-12-10", text: "We are hiring CTO", authorKey: "a1" }, title: "CTO", company: "Acme", location: "Remote", scoring: {} , author: { authorKey: "a1", displayName: "Alex Doe", professionalRole: "Recruiter", company: "Acme", verificationSignals: [], contradictorySignals: [] }}], "2026-12-10")
    expect(run.sourcePosts[0].sourceIdentification?.sourceIdentificationStatus).toBe("IDENTIFIED")
    expect(run.opportunities[0].sourceIdentification?.authorFullName).toBe("Alex Doe")
  })
  test("canonicalizes UI-provided post URL without inventing identity", () => {
    expect(canonicalizeSourceUrl("https://www.linkedin.com/posts/a_post-123/?utm_source=share&rcm=x")).toBe("https://www.linkedin.com/posts/a_post-123")
    expect(canonicalizeSourceUrl("not-a-url")).toBeNull()
  })
  test("gate rejects unidentified main records", () => {
    const run = buildRun([{ post: { sourcePostId: "p1", originalPostUrl: "", discoveryChannel: "FEED", firstSeenAt: "2026-12-10", text: "Unknown", authorKey: undefined }, title: "Unknown", scoring: {} }], "2026-12-10")
    const result = gateResult(run.sourcePosts, run.opportunities as any, [], run.authors, run.companies, run.professionalRelationships, run.verificationResults, "2026-12-10")
    expect(result.status).toBe("FAIL")
    expect(result.errors.some((e) => e.includes("source identification"))).toBe(true)
  })
})
