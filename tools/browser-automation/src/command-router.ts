import { loadSearchInput } from "./input.ts"
import { loadLocalApplicationHistory } from "./history.ts"
import { writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { applyReportFilters, parseReportFilters } from './report-dates.ts'
import { resolveLinkedInLocations } from './linkedin-geography.ts'
import { loadSourceRegistry } from './source-registry.ts'

export type RoutedCommand = { channels: ("HH" | "LINKEDIN_JOBS" | "LINKEDIN_POSTS" | "LINKEDIN_FEED")[]; inputFile?: string; explicitQuery?: string; linkedinLocations?: string[] }
export function routeScrapeArgs(args: string[]): RoutedCommand {
  const tokens = [...args]; if (tokens[0]?.toLowerCase() === "scrape") tokens.shift()
  let channels: RoutedCommand["channels"] = ["HH", "LINKEDIN_JOBS", "LINKEDIN_POSTS", "LINKEDIN_FEED"]
  if (/^hh\.ru?$/i.test(tokens[0] ?? "")) { channels = ["HH"]; tokens.shift() }
  else if (/^linkedin$/i.test(tokens[0] ?? "")) { channels = ["LINKEDIN_JOBS", "LINKEDIN_POSTS", "LINKEDIN_FEED"]; tokens.shift() }
  const linkedinLocations: string[] = []
  for (let i=0; i<tokens.length;) {
    if (tokens[i] !== '--linkedin-location') { i++; continue }
    const value = tokens[i+1]
    if (!value?.trim() || value.startsWith('--')) throw new Error('--linkedin-location requires a location')
    linkedinLocations.push(...value.split(','))
    tokens.splice(i, 2)
  }
  const filtersWithValues = new Set(['--published','--first-seen','--last-seen','--novelty','--timezone','--as-of'])
  for(let i=tokens.length-1;i>=0;i--)if(filtersWithValues.has(tokens[i]))tokens.splice(i,2)
  const rest = tokens.filter(v => v && !['--headless','--standalone','continue'].includes(v))
  const file = rest.find(v => /[\\/]/.test(v) || /\.(txt|md|json)$/i.test(v))
  const explicitQuery = rest.filter(v => v !== file).join(" ") || undefined
  return { channels, inputFile: file, explicitQuery, ...(linkedinLocations.length ? { linkedinLocations } : {}) }
}
export async function runScrapeCommand(args = process.argv.slice(2), options: {root?:string; client?:any} = {}): Promise<any> {
  const { PersistentSearch } = await import('./persistent-search.ts')
  if (args.includes('--replay-snapshot')) {
    const { runSnapshot } = await import('./snapshot-replay.ts')
    const report = await runSnapshot(args)
    console.log(JSON.stringify({runId:report.runId, status:report.status, mode:report.mode, metrics:report.metrics, filters:report.filters},null,2))
    return report
  }
  const routed = routeScrapeArgs(args)
  const file = routed.inputFile ? await loadSearchInput(routed.inputFile) : undefined
  const zoneIndex=args.indexOf('--timezone'), asOfIndex=args.indexOf('--as-of')
  const timezone=(zoneIndex<0?undefined:args[zoneIndex+1])??process.env.SCRAPE_REPORT_TIMEZONE??'Europe/Moscow'
  const filters=parseReportFilters(args,asOfIndex<0?new Date().toISOString():args[asOfIndex+1],timezone)
  const query = routed.explicitQuery ?? file?.parameters.query ?? process.env.BROWSER_QUERY ?? "CTO CIO CDTO Head of Technology"
  const queries = query === "CTO CIO CDTO Head of Technology" ? ["CTO", "CIO", "CDTO", "Head of Technology", "Head of Engineering"] : [query]
  const channels = (file?.parameters.channels ?? routed.channels) as RoutedCommand["channels"]
  const linkedinLocations = channels.includes("LINKEDIN_JOBS")
    ? resolveLinkedInLocations(routed.linkedinLocations ?? file?.parameters.linkedinLocations ?? process.env.LINKEDIN_JOB_LOCATIONS)
    : undefined
  const params = { timezone, query, queries, location: file?.parameters.location ?? process.env.BROWSER_LOCATION, linkedinLocations, maxPages: file?.parameters.maxSearchPages ?? file?.parameters.maxPages ?? 2, saveAllObservedCards: true, maxDetails: file?.parameters.maxDetails ?? 5, channels, rawCommand: args.join(" "), resolvedCommand: `scrape ${channels.join(",")}`, configurationSources: [routed.inputFile ? "input-file" : "default-profile", routed.explicitQuery ? "explicit-command" : "default-query"], appliedOverrides: [routed.explicitQuery ? "explicit-query" : "none"], entryPoint: "tools/browser-automation/src/command-router.ts" }
  console.log(JSON.stringify({ event: "SEARCH_CONFIGURATION", sources: channels, parameters: params, inputFile: file?.path ?? null }))
  const session = await new PersistentSearch(options.root??(process.cwd().endsWith('browser-automation')?resolve(process.cwd(),'../..'):process.cwd()),undefined,params).init()
  const finish=async(errors:any[])=>{
    const report=session.finish(errors)
    const view={runId:report.runId,filters,matched:applyReportFilters(report.records,filters)}
    await writeFile(resolve(session.root,'job_scraper/runs',report.runId+'.view.json'),JSON.stringify(view,null,2))
    return {...report,filteredCount:view.matched.length,filters}
  }
  if (!args.includes('--standalone')) {
    try {
      const { runMcpScrape } = await import('./mcp-scrape.ts')
      const sourceRegistry=file?await loadSourceRegistry(file.path):undefined
      const errors = await runMcpScrape(session,{...params,sourceRegistry,continue:args.includes('continue')},options.client)
      const report=await finish(errors);console.log(JSON.stringify(report,null,2));return report
    } catch(error) {session.finish([{status:'FAILED',error:String(error)}]);throw error} finally {session.close()}
  }
  const [{BrowserManager},{runUnifiedSearch}] = await Promise.all([import('./browser-manager.ts'),import('./orchestrator.ts')])
  const history = await loadLocalApplicationHistory()
  const manager = new BrowserManager({ headless: process.argv.includes("--headless") })
  try {
    const result = await runUnifiedSearch({...params,onDiscovered: record => { session.save(record,params.query) }}, manager, history)
    const output = { command: "scrape", configuration: params, applicationHistory: { localTrackerStatus: history.status, hhApplicationHistoryStatus: "NOT_CONNECTED", linkedinApplicationHistoryStatus: "MCP_VERIFIED_READ_ONLY", reconciliationStatus: "LOCAL_ONLY; PLATFORM_HISTORY_REQUIRES_INTERACTIVE_MCP" }, ...result }
    const outputRoot = process.cwd().endsWith("browser-automation") ? resolve(process.cwd(), "..", "..") : process.cwd()
    await writeFile(resolve(outputRoot, "unified-search-results.json"), JSON.stringify(output, null, 2), "utf8")
    await writeFile(resolve(outputRoot, "unified-search-results.md"), `# Unified search results\n\nSources: ${routed.channels.join(", ")}\n\nRecords: ${result.records.length}\n`, "utf8")
    const report=await finish(result.channelErrors);console.log(JSON.stringify(report, null, 2)); return report
  } finally { session.close(); await manager.close() }
}
if (process.argv[1]?.endsWith("command-router.ts")) await runScrapeCommand()
