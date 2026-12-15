import { buildRun, type FeedObservation } from "./workflow.ts"
import { gateResult, type ContractEvidence } from "./quality-gate.ts"
import type { JobCard } from "../helpers.ts"

export interface ProductionInput { jobs: JobCard[]; posts: FeedObservation[]; now: string; evidence?: ContractEvidence[] }

export function runProductionDiscovery(input: ProductionInput) {
  const jobObservations: FeedObservation[] = input.jobs.filter((job) => /^https:\/\/([a-z-]+\.)?linkedin\.com\/jobs\/view\/\d+\/?(?:\?.*)?$/i.test(job.url)).map((job) => ({
    post: { sourcePostId: `job:${job.id}`, originalPostUrl: job.url, discoveryChannel: "JOBS", firstSeenAt: input.now, publishedAt: job.date ?? undefined, text: `${job.title} ${job.company ?? ""} ${job.location ?? ""}`, hasVacancyLink: true },
    title: job.title, company: job.company ?? undefined, location: job.location ?? undefined, vacancyKey: `job:${job.id}`, jobUrl: job.url, scoring: { vacancyConfirmation: 35, contentSpecificity: 10 },
  }))
  const run = buildRun([...jobObservations, ...input.posts], input.now)
  const gate = gateResult(run.sourcePosts, run.opportunities as any, input.evidence ?? [], run.authors, run.companies, run.professionalRelationships, run.verificationResults, input.now)
  const eligible = (o: typeof run.opportunities[number]) => o.sourceIdentification?.sourceIdentificationStatus === "IDENTIFIED" && !["ADVERTISEMENT", "TALENT_POOL", "SELF_PROMOTION", "CLOSED_VACANCY"].includes(o.contentType)
  const admitted = run.opportunities.filter(eligible)
  const quarantined = run.opportunities.filter((o) => !eligible(o))
  return { ...run, admitted, quarantined, qualityGate: gate, sourceIdentificationCoverage: run.opportunities.length ? admitted.filter((o) => o.sourceIdentification?.sourceIdentificationStatus === "IDENTIFIED").length / run.opportunities.length : 1 }
}
