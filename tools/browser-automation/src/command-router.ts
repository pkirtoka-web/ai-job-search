import {createHash,randomUUID} from 'node:crypto'
import {readFileSync,existsSync} from 'node:fs'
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
  else if (/^linkedin$/i.test(tokens[0] ?? "")) {
    channels = ["LINKEDIN_JOBS", "LINKEDIN_POSTS", "LINKEDIN_FEED"]
    tokens.shift()
    const pair = tokens.slice(0,3).join(' ').toLowerCase()
    if (pair === 'jobs and feed' || pair === 'feed and jobs') {
      channels = ["LINKEDIN_JOBS", "LINKEDIN_FEED"]
      tokens.splice(0,3)
    } else if (/^(jobs|feed|posts)$/i.test(tokens[0] ?? '')) {
      channels = [channels.find(c => c === 'LINKEDIN_' + tokens[0].toUpperCase())!]
      tokens.shift()
    }
  }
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

export const repository=resolve(import.meta.dirname,'../../..')
export async function planScrape(args:string[],root=repository){
 const routed=routeScrapeArgs(args)
 const narrow=routed.channels.length<4
 const file=narrow?undefined:await loadSearchInput(routed.inputFile??'Source.txt',root)
 const sourceFilePath=file?.path??null
 let registry:Awaited<ReturnType<typeof loadSourceRegistry>>=[]
 let sourceFileHash=null
 if(file)try{
  sourceFileHash=createHash('sha256').update(readFileSync(file.path)).digest('hex')
  if(file.format!=='.json')registry=await loadSourceRegistry(file.path)
  if(!registry.length&&!file.parameters.channels&&file.format==='.txt')throw Error('No source entries')
 }catch(e){throw Error('SOURCE_FILE_ERROR '+file.path+' '+String(e))}
 const channels=(file?.parameters.channels??routed.channels) as RoutedCommand['channels']
 const eligible=registry.filter(r=>r.executionStatus==='PENDING'&&r.canonicalDomain&&r.sourceType!=='LINKEDIN_ONLY')
 const aliases=registry.filter(r=>r.executionStatus==='ALIAS').length
 const priority=(r:any)=>['yandex.ru','job.mts.ru','team.vk.company'].indexOf(r.canonicalDomain)
 const first=eligible.filter(r=>priority(r)>=0).sort((a,b)=>priority(a)-priority(b))
 const plannedSources=[...first.map(r=>r.sourceId),...channels,...eligible.filter(r=>priority(r)<0).map(r=>r.sourceId)]
 const queries=(routed.explicitQuery??file?.parameters.query??process.env.BROWSER_QUERY??'CTO,CIO,CDTO,Head of Engineering,Head of Technology').split(',').map(x=>x.trim()).filter(Boolean)
 const runId='scrape-'+Date.now()+'-'+randomUUID().slice(0,8)
 const plan={runId,sourceFilePath,sourceFileHash,sourceEntriesTotal:registry.length,uniquePortals:registry.filter(r=>r.canonicalDomain&&r.executionStatus!=='ALIAS').length,eligiblePortals:eligible.length,aliases,invalidSources:registry.filter(r=>!r.canonicalDomain).length,plannedSources,registry,channels,queries,parameters:file?.parameters}
 return plan
}
export async function runScrapeCommand(args = process.argv.slice(2), options: {root?:string; client?:any} = {}): Promise<any> {
  const { PersistentSearch } = await import('./persistent-search.ts')
  if (args.includes('--replay-snapshot')) {
    const { runSnapshot } = await import('./snapshot-replay.ts')
    const report = await runSnapshot(args)
    console.log(JSON.stringify({runId:report.runId, status:report.status, mode:report.mode, metrics:report.metrics, filters:report.filters},null,2))
    return report
  }
  const root=options.root??repository
  const checkpoint=resolve(root,'job_scraper','scrape-checkpoint.json')
  const continuing=args.includes('continue')
  let prior=continuing&&existsSync(checkpoint)?JSON.parse(readFileSync(checkpoint,'utf8')):null
  const retry=continuing&&args[2]==='--retry-transient'?args[3]:undefined
  if(retry){
   if(!/^scrape-\d+-[a-f\d]{8}$/.test(retry)||prior&&prior.runId!==retry)throw Error('Invalid retry target')
   const priorPlan=JSON.parse(readFileSync(resolve(root,'job_scraper/runs',retry,'source-execution-plan.json'),'utf8'))
   if(priorPlan.sourceFilePath!==resolve(root,'job_scraper','Source.txt'))throw Error('Retry requires default registry')
   prior={runId:retry,args:['scrape'],hash:priorPlan.sourceFileHash}
  }
  if(continuing&&!prior)throw Error('No unfinished scrape checkpoint')
  if(prior){
   if(!/^scrape-\d+-[a-f\d]{8}$/.test(prior.runId)||!Array.isArray(prior.args))throw Error('Invalid scrape checkpoint')
   args=prior.args
  }
  const routed=routeScrapeArgs(args)
  const plan=await planScrape(args,root)
  if(prior){
   if(prior.hash!==plan.sourceFileHash)throw Error('SOURCE_FILE_ERROR '+plan.sourceFilePath+' changed since checkpoint')
   plan.runId=prior.runId
  }
  const {registry,...summary}=plan
  console.log(JSON.stringify(summary))
  const file=plan.sourceFilePath?{path:plan.sourceFilePath,parameters:plan.parameters??{}}:undefined
  const zoneIndex=args.indexOf('--timezone'), asOfIndex=args.indexOf('--as-of')
  const timezone=(zoneIndex<0?undefined:args[zoneIndex+1])??process.env.SCRAPE_REPORT_TIMEZONE??'Europe/Moscow'
  const filters=parseReportFilters(args,asOfIndex<0?new Date().toISOString():args[asOfIndex+1],timezone)
  const query=routed.explicitQuery??(file?.parameters.query?.includes(',')?undefined:file?.parameters.query)??process.env.BROWSER_QUERY??"CTO CIO CDTO Head of Technology"
  const {channels,queries}=plan
  const linkedinLocations = channels.includes("LINKEDIN_JOBS")
    ? resolveLinkedInLocations(routed.linkedinLocations ?? file?.parameters.linkedinLocations ?? process.env.LINKEDIN_JOB_LOCATIONS)
    : undefined
  const params = { timezone, query, queries, location: file?.parameters.location ?? process.env.BROWSER_LOCATION, linkedinLocations,
    maxFeedScrolls: file?.parameters.maxFeedScrolls, maxPages: file?.parameters.maxSearchPages ?? file?.parameters.maxPages ?? 2, saveAllObservedCards: true, maxDetails: file?.parameters.maxDetails ?? 5, channels, rawCommand: args.join(" "), resolvedCommand: `scrape ${channels.join(",")}`, configurationSources: [routed.inputFile ? "input-file" : "default-profile", routed.explicitQuery ? "explicit-command" : "default-query"], appliedOverrides: [routed.explicitQuery ? "explicit-query" : "none"], entryPoint: "tools/browser-automation/src/command-router.ts" }
  console.log(JSON.stringify({ event: "SEARCH_CONFIGURATION", sources: channels, parameters: params, inputFile: file?.path ?? null }))
  const session = await new PersistentSearch(root,plan.runId,params).init()
  const finish=async(errors:any[])=>{
    const report=session.finish(errors)
    session.store.writeViewer(root)
    const view={runId:report.runId,filters,matched:applyReportFilters(report.records,filters)}
    await writeFile(resolve(session.root,'job_scraper/runs',report.runId+'.view.json'),JSON.stringify(view,null,2))
    return {...report,filteredCount:view.matched.length,filters}
  }
  if (!args.includes('--standalone')) {
    try {
      const client=options.client??(process.env.SCRAPE_CONNECTED==='1'?(await import('./connected.ts')).connectedClient():undefined)
      const {executePlan}=await import('./execute-plan.ts')
      const errors=await executePlan(session,plan,{...params,retryTransient:!!retry},args,client)
      const report=await finish(errors)
      console.log(JSON.stringify({...report.metrics,allChatPages:report.allChatPages.length,registry:report.runId+".html"}))
      return report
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
if (process.argv[1]?.endsWith("command-router.ts")){
 try{await runScrapeCommand()}finally{if(process.env.SCRAPE_CONNECTED==='1')process.stdin.pause()}
}
