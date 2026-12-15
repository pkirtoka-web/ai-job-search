import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { acceptanceCards, decodeEvidence, snapshotFeedLeads } from './vacancy-import.ts'
import { PersistentSearch } from './persistent-search.ts'
import { approximatePublication, applyReportFilters, parseReportFilters } from './report-dates.ts'

export async function runSnapshot(args:string[]){
 const option=(name:string)=>{const i=args.indexOf(name);return i<0?undefined:args[i+1]}
 const input=option('--replay-snapshot'), root=option('--root')
 if(!input||!root||input.startsWith('--')||root.startsWith('--'))throw new Error('Replay requires --replay-snapshot <capture.json> --root <workspace>')
 const runId=option('--run-id')??'snapshot-'+Date.now()
 if(!/^[\w-]+$/.test(runId))throw new Error('Invalid run ID')
 const data=JSON.parse(readFileSync(resolve(input),'utf8'))
 if(!data?.evidence?.jobsSnapshot||!data?.evidence?.hhCards)throw new Error('Expected a LinkedIn Jobs + HH MCP capture')
 const observedAt=String(data.observedAt??data.results?.find((x:any)=>x.provenance?.browser?.capturedAt)?.provenance.browser.capturedAt??'')
 if(!observedAt||!Number.isFinite(new Date(observedAt).getTime()))throw new Error('Snapshot observation timestamp unavailable')
 const tz=option('--timezone')??process.env.SCRAPE_REPORT_TIMEZONE??'Europe/Moscow'
 const filters=parseReportFilters(args,option('--as-of')??observedAt,tz)
 const rows=acceptanceCards(data)
 const jobs=decodeEvidence(data.evidence.jobsSnapshot)
 const sourceErrors=Array.isArray(data.errors)?[...data.errors]:[]
 const limitations=Array.isArray(data.limitations)?data.limitations:[]
 if(data.state==='PARTIAL'||data.summary?.status==='PARTIAL')sourceErrors.push({status:'PARTIAL_CAPTURE',detail:'Historical capture is incomplete; omitted sources were not rechecked.'})
 const coverage={
  LINKEDIN_JOBS:{observed:rows.filter(r=>r.source==='linkedin').length,status:'OBSERVED_SNAPSHOT_ONLY',location:String(jobs).match(/button "Location ([^"]+)"/)?.[1]??null,badge:String(jobs).match(/"([\d+]+ results)"/)?.[1]??null},
  HH:{observed:rows.filter(r=>r.source==='hh').length,status:'OBSERVED_SNAPSHOT_ONLY'},
  LINKEDIN_FEED:{observed:data.summary?.feedPostsReviewed??null,status:'HISTORICAL_SAMPLE_ONLY',reportedMatches:data.summary?.feedMatches??null},
  LINKEDIN_POSTS:{observed:null,status:'NOT_CHECKED'}
 }
 const session=await new PersistentSearch(resolve(root),runId,{mode:'SNAPSHOT_REPLAY',timezone:tz,coverage,limitations},observedAt).init()
 try{
  for(const row of rows){
   const datePostedApproximate=row.datePosted?null:approximatePublication(row.publicationDateRaw,observedAt,tz)
   session.save({...row,datePostedApproximate,datePostedPrecision:row.datePosted?'EXACT':datePostedApproximate?'APPROXIMATE':'UNKNOWN',observationEvidenceAt:observedAt},'snapshot replay',observedAt)
  }
  for(const lead of snapshotFeedLeads(data.evidence.feedEvidence))session.store.lead(runId,lead)
  const report=session.finish(sourceErrors)
  const view={runId:report.runId,status:report.status,mode:'SNAPSHOT_REPLAY',coverage,limitations,metrics:report.metrics,filters,matched:applyReportFilters(report.records,filters)}
  writeFileSync(resolve(root,'job_scraper/runs',runId+'.view.json'),JSON.stringify(view,null,2))
  return {...report,...view}
 }finally{session.close()}
}
