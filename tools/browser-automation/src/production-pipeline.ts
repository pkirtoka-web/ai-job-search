import { readFile, writeFile, rename } from "node:fs/promises"
import { resolve } from "node:path"
import { ChromeDevToolsMcpClient } from "./mcp-client.ts"
import { CareerPortalExecutor, type PortalConfig, type RawCareerCard } from "./career-portal-executor.ts"
import { assessFitScore } from "./fit-score.ts"
import { classifyRole } from "./extraction.ts"

const PORTALS: PortalConfig[] = [
  { sourceId: "yandex", portalId: "yandex-careers", companyName: "Яндекс", url: "https://yandex.ru/jobs/vacancies", searchInput: "Начать поиск вакансий", searchSubmit: "Найти", cardSelector: 'a[href*="/jobs/vacancies/"]' },
  { sourceId: "mts", portalId: "mts-careers", companyName: "МТС", url: "https://job.mts.ru/vacancies", searchInput: "Профессия или направление", searchSubmit: "Найти", cardSelector: 'a[href*="/vacancy/"]' },
  { sourceId: "vk", portalId: "vk-careers", companyName: "VK", url: "https://team.vk.company/vacancy/", searchInput: "", searchSubmit: "Применить", cardSelector: 'a[href*="/vacancy/"]', titleSelector: "h3" },
]

async function atomic(path: string, value: unknown): Promise<void> { const tmp = `${path}.${process.pid}.tmp`; await writeFile(tmp, JSON.stringify(value, null, 2), "utf8"); JSON.parse(await readFile(tmp, "utf8")); await rename(tmp, path) }
async function loadCards(path: string): Promise<RawCareerCard[]> { try { return (JSON.parse(await readFile(path, "utf8")) as { cards?: RawCareerCard[] }).cards ?? [] } catch { return [] } }
async function persistCards(path: string, runId: string, cards: RawCareerCard[]): Promise<void> { const previous = await loadCards(path); const merged = [...previous.filter(card => card.runId !== runId), ...cards]; await atomic(path, { runId, cards: merged }) }

export async function runProductionCareerPipeline(options: { runId: string; scope?: string[]; queries?: string[]; outputRoot: string; client?: ChromeDevToolsMcpClient }): Promise<any> {
  const client = options.client ?? new ChromeDevToolsMcpClient(); await client.connect();
  const scope = new Set(options.scope?.length ? options.scope : PORTALS.map(portal => portal.sourceId)); const portals = PORTALS.filter(portal => scope.has(portal.sourceId));
  const rawPath = resolve(options.outputRoot, "raw-vacancy-cards.json"); const executions: any[] = []; const details: any[] = []
  const executor = new CareerPortalExecutor(client, cards => persistCards(rawPath, options.runId, cards));
  try { for (const portal of portals) { const result = await executor.execute(portal, options.runId, options.queries ?? ["директор", "руководитель", "архитектура", "разработка", "технологии"], 1); executions.push(result); details.push(...result.detailPages.map(detail => ({ ...detail, sourceId: portal.sourceId, portalId: portal.portalId }))) } }
  finally { await client.disconnect() }
  const cards = await loadCards(rawPath); const records = await Promise.all(details.map(async detail => { const description = detail.originalDescription; const fit = await assessFitScore({ title: detail.url, description }); return { source: "career", sourceId: detail.sourceId, portalId: detail.portalId, canonicalUrl: detail.url, title: detail.url, company: { name: executions.find(x => x.config.sourceId === detail.sourceId)?.config.companyName ?? "" }, locations: [], description, descriptionText: description, skills: [], provenance: {}, warnings: [], relevance: classifyRole(detail.url), vacancyAvailabilityStatus: "UNKNOWN", applicationStatus: "UNKNOWN", processingResult: "QUARANTINED", fitScore: fit.fitScore, fitScoreStatus: fit.status, fitAssessment: fit } }));
  const output = { runId: options.runId, actualBrowserProvider: "ChromeDevToolsMCP", rawCards: cards, sourceExecutions: executions, records, counters: { sourceAttempts: executions.length, rawCards: cards.filter(card => card.runId === options.runId).length, details: details.length, admitted: 0, quarantined: records.length, excluded: 0, failed: executions.filter(x => x.status === "FAILED").length } };
  await atomic(resolve(options.outputRoot, "source-execution-results.json"), { runId: options.runId, executions, counters: output.counters });
  await atomic(resolve(options.outputRoot, "unified-search-results.json"), output);
  await atomic(resolve(options.outputRoot, "scrape-execution-trace.json"), { runId: options.runId, provider: "ChromeDevToolsMCP", toolCalls: "programmatic MCP client", sourceExecutions: executions, detailCount: details.length });
  await atomic(resolve(options.outputRoot, "unified-search-results.md"), `# Unified search results\n\nRun: ${options.runId}\nProvider: ChromeDevToolsMCP\n\nRaw cards: ${output.counters.rawCards}\nDetails: ${output.counters.details}\nQuarantined: ${output.counters.quarantined}\n`);
  return output
}
