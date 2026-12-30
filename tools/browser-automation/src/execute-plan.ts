import {reviewCoverage,sourceErrors} from './coverage-review.ts'
import {resolve} from 'node:path'
import {appendFileSync,writeFileSync,readFileSync,existsSync,mkdirSync,renameSync,unlinkSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {ChromeDevToolsMcpClient} from './mcp-client.ts'
import {BrowserTabManager} from './browser-tab-manager.ts'
import {runMcpScrape} from './mcp-scrape.ts'
import {failure} from './career-portal-executor.ts'
import type {PersistentSearch} from './persistent-search.ts'
import type {planScrape} from './command-router.ts'
function chrome(){
 if(process.platform!=='win32')return null
 try{
  const result=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
   '$p=Get-Process -Name chrome -ErrorAction Stop; @($p.Count,($p | Measure-Object WorkingSet64 -Sum).Sum,($p | Measure-Object PrivateMemorySize64 -Sum).Sum) | ConvertTo-Json -Compress'],{timeout:6000,windowsHide:true,encoding:'utf8'})
  const [processes,workingSet,privateBytes]=JSON.parse(result)
  return {processes,workingSet,privateBytes}
 }catch{return null}
}
function atomic(path:string,data:any){
 writeFileSync(path+'.tmp',JSON.stringify(data,null,2))
 renameSync(path+'.tmp',path)
}
export async function executePlan(session:PersistentSearch,plan:Awaited<ReturnType<typeof planScrape>>,params:any,args:string[],client:any=new ChromeDevToolsMcpClient()){
 const {runId,root}=session
 const dir=resolve(root,'job_scraper/runs',runId)
 mkdirSync(dir,{recursive:true})
 const path=(file:string)=>resolve(dir,file)
 const checkpoint=resolve(root,'job_scraper/scrape-checkpoint.json')
 const load=(name:string,fallback:any)=>existsSync(path(name))?JSON.parse(readFileSync(path(name),'utf8')):fallback
 const results=load('source-execution-results.json',{runId,executions:[]})
 const rows:any[]=results.executions
 const memory:any[]=load('browser-memory-metrics.json',[])
 const errors:any[]=[]
 if(params.retryTransient){
  for(const r of rows){
   if(!r.sourceId.startsWith('source-entry-')||r.recordsSaved||r.retryHistory?.length||r.executionStatus!=='SOURCE_UNAVAILABLE')continue
   if(!/context.*destroyed|same JavaScript world|reading 'innerText'|malformed DOM/i.test(r.errorReason))continue
   r.retryHistory=[{status:r.executionStatus,reason:r.errorReason,durationMs:r.durationMs,openedTabIds:[...r.openedTabIds]}]
   r.executionStatus='NOT_ATTEMPTED'
   r.errorReason=null
  }
 }
 let row:any
 const tabs=new BrowserTabManager(client,runId,event=>{
  appendFileSync(path('browser-tab-lifecycle.jsonl'),JSON.stringify(event)+'\n')
  if(event.event==='opened')row.openedTabIds.push(event.pageId)
  if(event.event==='closed')row.closedTabIds.push(event.pageId)
 })
 if(memory.length){
  const last=memory.at(-1)
  if(last.remainingAgentOwnedTabs||last.unhandledCleanupErrors)throw Error('CLEANUP_UNVERIFIED')
  tabs.opened=last.openedTabs;tabs.closed=last.closedTabs;tabs.peak=last.peakAgentOwnedTabs;tabs.retries=last.cleanupErrors
 }
 const measure=(phase:string)=>{
  const {rss,heapUsed}=process.memoryUsage()
  memory.push({runId,phase,at:new Date().toISOString(),node:{rss,heapUsed},chromeAll:client.callTool?chrome():null,...tabs.metrics()})
  atomic(path('browser-memory-metrics.json'),memory)
 }
 const blank=(sourceId:string,suppliedUrl:string|null,executionStatus:string,plannedQueries:string[])=>({
  runId,sourceId,suppliedUrl,actualUrlOpened:null,finalUrl:null,searchMethod:null,plannedQueries,executedQueries:[],skippedQueries:plannedQueries,
  searchEvidence:[],pagesVisited:0,rawCardsCount:0,recordsSaved:0,newRecords:0,existingRecords:0,unknownRecords:0,
  executionStatus,errorReason:null,openedTabIds:[],closedTabIds:[],remainingOwnedTabs:[],durationMs:0})
 const stop=()=>{tabs.cancelled=true}
 const attach=(r:any)=>{
  r.errorReason??=r.executionStatus==='URL_UNVERIFIED'?'No confirmed URL':r.executionStatus==='ALIAS'?'Shared portal':r.executionStatus==='REFERENCE_ONLY'?'Reference article':null
 }
 const persist=()=>{
  results.totals={planned:plan.plannedSources.length,attempted:rows.filter(r=>r.openedTabIds.length).length,
   rawCards:rows.reduce((s,r)=>s+r.rawCardsCount,0),saved:rows.reduce((s,r)=>s+r.recordsSaved,0)}
  atomic(path('source-execution-results.json'),results)
  atomic(checkpoint,{runId,args,hash:plan.sourceFileHash})
 }
 atomic(path('source-execution-plan.json'),plan)
 if(!rows.length){
  for(const r of plan.registry)rows.push(blank(r.sourceId,r.suppliedUrl,r.executionStatus==='PENDING'?r.canonicalDomain?'NOT_ATTEMPTED':'URL_UNVERIFIED':r.executionStatus,plan.queries))
  for(const ch of plan.channels)rows.push(blank(ch,ch==='HH'?'https://hh.ru/search/vacancy':ch==='LINKEDIN_JOBS'?'https://www.linkedin.com/jobs/search/':ch==='LINKEDIN_POSTS'?'https://www.linkedin.com/search/results/content/':'https://www.linkedin.com/feed/','NOT_ATTEMPTED',ch==='LINKEDIN_FEED'?[]:[params.query]))
 }
 for(const r of rows)attach(r)
 persist()
 process.on('SIGINT',stop);process.on('SIGTERM',stop)
 try{
  await client.connect()
  await tabs.start()
  measure('before')
  for(const sourceId of plan.plannedSources){
   row=rows.find(r=>r.sourceId===sourceId)
   if(row.executionStatus!=='NOT_ATTEMPTED')continue
   if(tabs.halted||tabs.cancelled)break
   const start=Date.now()
   tabs.sourceId=sourceId
   const source=plan.registry.find(r=>r.sourceId===sourceId)
   const ids=new Set<string>()
   if(row.recordsSaved){
    for(const rec of session.store.db.prepare('SELECT internalVacancyId,payload FROM vacancy_observations WHERE runId=?').iterate(runId)){
     const prior=JSON.parse(String(rec.payload))
     if(prior.sourceId===sourceId||sourceId==='HH'&&prior.source==='hh'||sourceId==='LINKEDIN_JOBS'&&prior.source==='linkedin')ids.add(String(rec.internalVacancyId))
    }
   }
   session.onSaved=(id,r,q)=>{
    if(r.descriptionText||r.descriptionRaw||q==='continue')return
    const obs:any=session.store.db.prepare('SELECT discoveryStatus FROM vacancy_observations WHERE internalVacancyId=? AND runId=?').get(id,runId)
    const data={runId,sourceId,internalVacancyId:id,query:q,observedAt:new Date().toISOString(),card:r,discoveryStatus:obs.discoveryStatus}
    appendFileSync(path('cards.jsonl'),JSON.stringify(data)+'\n')
    row.rawCardsCount++;row.recordsSaved++
    if(!ids.has(id)){
     ids.add(id)
     row[obs.discoveryStatus==='NEW'?'newRecords':obs.discoveryStatus==='OLD'?'existingRecords':'unknownRecords']++
    }
   }
   try{
    const failures=await runMcpScrape(session,{...params,tabs,channels:source?[]:[sourceId],sourceRegistry:source?[source]:[],
     onPublications:(url:string,step:number,data:any)=>{row.actualUrlOpened??=url;row.finalUrl=data?.url??null;row.searchEvidence.push({url:data?.url,step,count:data?.posts?.length})},
     onPage:(ev:any,location?:string)=>{
      row.actualUrlOpened??=ev?.url;row.finalUrl=ev?.url
      row.searchEvidence.push({url:ev?.url,query:params.query,location,count:ev?.cards?.length,empty:ev?.explicitEmpty,examples:ev?.cards?.slice(0,3).map((c:any)=>c.url??c.externalVacancyId)})
     },
     onExecution:(e:any)=>Object.assign(row,{actualUrlOpened:e.actualUrlOpened||null,finalUrl:e.finalUrl||null,searchMethod:e.searchMethod,executedQueries:e.executedQueries,skippedQueries:e.skippedQueries,searchEvidence:e.searchEvidence,pagesVisited:e.pagesVisited,executionStatus:e.status,errorReason:e.errors.join(' | ')||null})
    },client)
    if(!source){
     const config=JSON.parse(String(session.store.db.prepare('SELECT config FROM search_runs WHERE runId=?').get(runId)?.config))
     const c=config.coverage?.[sourceId]
     const posts=/POSTS|FEED/.test(sourceId)
     if(posts&&c)row.searchEvidence.push(c)
     row.pagesVisited=c?.pages??row.searchEvidence.length
     row.searchMethod=posts?'PUBLICATIONS':'SEARCH_URL'
     if(c?.observed){
      row.executedQueries=row.plannedQueries;row.skippedQueries=[]
      row.executionStatus=failures.length||c.stopReason==='SCROLL_LIMIT'?'PARTIAL_SEARCH':'SEARCHED_WITH_RESULTS'
      if(row.executionStatus==='PARTIAL_SEARCH')row.errorReason='Bounded coverage or source errors'
     }else {row.executionStatus='SOURCE_UNAVAILABLE';row.errorReason='No confirmed results'}
    }
    if(failures.length){
     row.errorReason=JSON.stringify(failures)
     if(row.executionStatus==='NOT_ATTEMPTED')row.executionStatus=failure(row.errorReason)
     errors.push(...failures)
    }
   }catch(error){row.errorReason=String(error);row.executionStatus=failure(error);errors.push({sourceId,error:String(error)})}
   finally{
    session.onSaved=undefined
    try{await tabs.cleanup()}catch(error){errors.push({sourceId,error:String(error)})}
    row.remainingOwnedTabs=[...tabs.active.keys()]
    row.durationMs+=Date.now()-start
    if(tabs.cancelled){row.executionStatus='NOT_ATTEMPTED';row.errorReason='CANCELLED'}
    measure(sourceId);persist()
   }
  }
 }catch(error){errors.push({status:'MCP_UNAVAILABLE',error:String(error)})}
 finally{
  try{await tabs.cleanup()}catch(error){errors.push({status:'CLEANUP_UNVERIFIED',error:String(error)})}
  process.off('SIGINT',stop);process.off('SIGTERM',stop)
  try{await client.disconnect()}catch(error){errors.push({error:String(error)})}
  measure('after')
  persist()
 }
 for(const change of reviewCoverage(dir))errors.push({status:'PARTIAL_SEARCH',...change})
 if(params.retryTransient&&!tabs.cancelled&&!tabs.halted)return sourceErrors(load('source-execution-results.json',results).executions)
 if(!errors.length&&(rows.some(r=>['NOT_ATTEMPTED','PARTIAL_SEARCH'].includes(r.executionStatus))||tabs.halted))errors.push({status:tabs.halted?'CLEANUP_UNVERIFIED':'PARTIAL'})
 if(!tabs.halted&&!tabs.cancelled&&!rows.some(r=>r.executionStatus==='NOT_ATTEMPTED'))unlinkSync(checkpoint)
 return errors
}
