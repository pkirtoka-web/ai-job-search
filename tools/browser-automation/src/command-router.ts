import { BrowserManager } from "./browser-manager.ts"
import { runUnifiedSearch } from "./orchestrator.ts"
import { loadSearchInput } from "./input.ts"
import { loadLocalApplicationHistory } from "./history.ts"
import { writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { runProductionCareerPipeline } from "./production-pipeline.ts"
import { loadSourceRegistry } from './source-registry.ts'

export type RoutedCommand = { channels: ("HH" | "LINKEDIN_JOBS" | "LINKEDIN_POSTS" | "LINKEDIN_FEED")[]; inputFile?: string; explicitQuery?: string }
export function routeScrapeArgs(args: string[]): RoutedCommand {
  const tokens = [...args]; if (tokens[0]?.toLowerCase() === "scrape") tokens.shift()
  let channels: RoutedCommand["channels"] = ["HH", "LINKEDIN_JOBS", "LINKEDIN_POSTS", "LINKEDIN_FEED"]
  if (/^hh\.ru?$/i.test(tokens[0] ?? "")) { channels = ["HH"]; tokens.shift() }
  else if (/^linkedin$/i.test(tokens[0] ?? "")) { channels = ["LINKEDIN_JOBS", "LINKEDIN_POSTS", "LINKEDIN_FEED"]; tokens.shift() }
  const rest = tokens.filter(v => v && !['--headless','--standalone','continue'].includes(v))
  const file = rest.find(v => /[\\/]/.test(v) || /\.(txt|md|json)$/i.test(v))
  const explicitQuery = rest.filter(v => v !== file).join(" ") || undefined
  return { channels, inputFile: file, explicitQuery }
}
export async function runScrapeCommand(args = process.argv.slice(2), options: {root?:string; client?:any} = {}): Promise<any> {
  const { PersistentSearch } = await import('./persistent-search.ts')
  const { runMcpScrape } = await import('./mcp-scrape.ts')
  const routed = routeScrapeArgs(args)
  const file = routed.inputFile ? await loadSearchInput(routed.inputFile) : undefined
  const query = routed.explicitQuery ?? file?.parameters.query ?? process.env.BROWSER_QUERY ?? "CTO CIO CDTO Head of Technology"
  const queries = query === "CTO CIO CDTO Head of Technology" ? ["CTO", "CIO", "CDTO", "Head of Technology", "Head of Engineering"] : [query]
  const params = { query, queries, location: file?.parameters.location ?? process.env.BROWSER_LOCATION, maxPages: file?.parameters.maxSearchPages ?? file?.parameters.maxPages ?? 2, saveAllObservedCards: true, maxDetails: file?.parameters.maxDetails ?? 5, channels: routed.channels, rawCommand: args.join(" "), resolvedCommand: `scrape ${routed.channels.join(",")}`, configurationSources: [routed.inputFile ? "input-file" : "default-profile", routed.explicitQuery ? "explicit-command" : "default-query"], appliedOverrides: [routed.explicitQuery ? "explicit-query" : "none"], entryPoint: "tools/browser-automation/src/command-router.ts" }
  console.log(JSON.stringify({ event: "SEARCH_CONFIGURATION", sources: routed.channels, parameters: params, inputFile: file?.path ?? null }))
  const history = await loadLocalApplicationHistory()
  const session = await new PersistentSearch(options.root??(process.cwd().endsWith('browser-automation')?resolve(process.cwd(),'../..'):process.cwd()),undefined,params).init()
  if (!args.includes('--standalone')) {
    try {
      const sourceRegistry=file?await loadSourceRegistry(file.path):undefined
      const errors = await runMcpScrape(session,{...params,sourceRegistry,channels:file?.parameters.channels??params.channels,continue:args.includes('continue')},options.client)
      const report=session.finish(errors);console.log(JSON.stringify(report,null,2));return report
    } catch(error) {session.finish([{status:'FAILED',error:String(error)}]);throw error} finally {session.close()}
  }
  const manager = new BrowserManager({ headless: process.argv.includes("--headless") })
  try {
    const result = await runUnifiedSearch({...params,onDiscovered: record => { session.save(record,params.query) }}, manager, history)
    const output = { command: "scrape", configuration: params, applicationHistory: { localTrackerStatus: history.status, hhApplicationHistoryStatus: "NOT_CONNECTED", linkedinApplicationHistoryStatus: "MCP_VERIFIED_READ_ONLY", reconciliationStatus: "LOCAL_ONLY; PLATFORM_HISTORY_REQUIRES_INTERACTIVE_MCP" }, ...result }
    const outputRoot = process.cwd().endsWith("browser-automation") ? resolve(process.cwd(), "..", "..") : process.cwd()
    await writeFile(resolve(outputRoot, "unified-search-results.json"), JSON.stringify(output, null, 2), "utf8")
    await writeFile(resolve(outputRoot, "unified-search-results.md"), `# Unified search results\n\nSources: ${routed.channels.join(", ")}\n\nRecords: ${result.records.length}\n`, "utf8")
    const report=session.finish(result.channelErrors);console.log(JSON.stringify(report, null, 2)); return report
  } finally { session.close(); await manager.close() }
}
if (process.argv[1]?.endsWith("command-router.ts")) await runScrapeCommand()
