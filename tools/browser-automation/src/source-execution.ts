import type { SourceRegistryItem } from "./source-registry.ts"

export type SourceExecutionResult = SourceRegistryItem & { runId: string; actualUrlOpened: string | null; actualBrowserProvider: string; executedRoleQueries: string[]; skippedRoleQueries: string[]; pagesVisited: number; cardsObserved: number; vacancyDetailsOpened: number; relevantVacanciesFound: number; status: "SEARCHED_WITH_RESULTS" | "SEARCHED_NO_MATCH" | "BLOCKED" | "URL_UNVERIFIED" | "REFERENCE_ONLY" | "LINKEDIN_ONLY" | "ALIAS" | "NOT_TESTED_BUDGET" | "FAILED"; errors: string[] }

export function selectPendingPortalBatch(registry: SourceRegistryItem[], batchSize = 8): SourceRegistryItem[] {
  const completed = new Set(registry.filter(x => ["SEARCHED_WITH_RESULTS", "SEARCHED_NO_MATCH", "BLOCKED", "CAREER_LISTING_NOT_FOUND", "FAILED"].includes(x.executionStatus)).map(x => x.portalId).filter(Boolean))
  return registry.filter(x => x.executionStatus === "PENDING" && x.portalId && !completed.has(x.portalId)).filter((x, i, all) => all.findIndex(y => y.portalId === x.portalId) === i).slice(0, batchSize)
}

export function createSourceExecutionLedger(registry: SourceRegistryItem[], runId: string, roleQueries: string[], attemptedUrls: Set<string>): SourceExecutionResult[] {
  return registry.map(source => {
    const attempted = !!source.suppliedUrl && attemptedUrls.has(source.suppliedUrl)
    const status = source.executionStatus === "REFERENCE_ONLY" ? "REFERENCE_ONLY" : source.executionStatus === "ALIAS" ? "ALIAS" : source.sourceType === "LINKEDIN_ONLY" ? "LINKEDIN_ONLY" : source.sourceType === "URL_UNVERIFIED" ? "URL_UNVERIFIED" : attempted ? "NOT_TESTED_BUDGET" : "NOT_TESTED_BUDGET"
    return { ...source, runId, actualUrlOpened: attempted ? source.suppliedUrl : null, actualBrowserProvider: "ChromeDevToolsMCP", executedRoleQueries: [], skippedRoleQueries: roleQueries, pagesVisited: attempted ? 1 : 0, cardsObserved: 0, vacancyDetailsOpened: 0, relevantVacanciesFound: 0, status, errors: attempted ? ["Direct navigation attempted; listing/search/detail inspection not completed within bounded global budget"] : ["Pending source; no vacancy search executed"] }
  })
}
