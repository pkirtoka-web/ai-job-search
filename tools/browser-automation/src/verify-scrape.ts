import {readFileSync,writeFileSync,copyFileSync,existsSync,createReadStream,createWriteStream} from 'node:fs'
import {once} from 'node:events'
import {resolve} from 'node:path'
import {createInterface} from 'node:readline'
import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {loadSourceRegistry} from './source-registry.ts'
export async function verify(root:string,id:string){
 if(!/^[\w-]+$/.test(id))throw Error('Invalid runId')
 const dir=resolve(root,'job_scraper/runs',id)
 const file=(name:string)=>resolve(dir,name)
 const read=(name:string)=>readFileSync(file(name),'utf8')
 const plan=JSON.parse(read('source-execution-plan.json'))
 const results=JSON.parse(read('source-execution-results.json'))
 const memory=JSON.parse(read('browser-memory-metrics.json'))
 const events=read('browser-tab-lifecycle.jsonl').trim().split(/\r?\n/).map(s=>JSON.parse(s))
 const issues:string[]=[]
 function check(ok:any,reason:string){if(!ok)issues.push(reason)}
 const registry=plan.sourceFilePath&&!plan.sourceFilePath.toLowerCase().endsWith('.json')?await loadSourceRegistry(plan.sourceFilePath):[]
 if(plan.sourceFilePath)check(createHash('sha256').update(readFileSync(plan.sourceFilePath)).digest('hex')===plan.sourceFileHash,'source hash')
 if(plan.sourceFilePath?.toLowerCase().endsWith('.txt')){
  const lines=readFileSync(plan.sourceFilePath,'utf8').split(/\r?\n/).filter(l=>/https?:\/\/|карьерный сайт|точной ссылки|через linkedin|\b[\w-]+\.(?:com|ru|ai|co|io|careers|bank|company)(?:\/|\s|$)/i.test(l))
  check(lines.every(l=>registry.some(r=>r.originalLine===l.replace(/\s+/g,' ').trim())),'source file independent line check')
 }
 const expected=registry.filter(r=>r.executionStatus==='PENDING'&&r.canonicalDomain).map(r=>r.sourceId)
 const rows:any[]=results.executions
 const byId=new Map(rows.map(r=>[r.sourceId,r]))
 const definitions=plan.registry as any[]
 check(registry.every(r=>definitions.some(x=>x.sourceId===r.sourceId&&x.originalLine===r.originalLine)),'source lines')
 check(registry.every(r=>!['REFERENCE_ONLY','ALIAS'].includes(r.executionStatus)||byId.get(r.sourceId)?.executionStatus===r.executionStatus),'non-searchable entries')
 check(results.totals.attempted===rows.filter(r=>r.openedTabIds.length).length&&results.totals.planned===plan.plannedSources.length,'source counts')
 check(plan.runId===id&&results.runId===id&&rows.every(r=>r.runId===id),'run identity')
 check(registry.length===plan.sourceEntriesTotal&&registry.every(r=>byId.get(r.sourceId)?.suppliedUrl===r.suppliedUrl),'registry entries')
 check(rows.length===byId.size&&rows.length===registry.length+plan.channels.length,'entry counts')
 check(expected.length===plan.eligiblePortals&&expected.length+plan.channels.length===plan.plannedSources.length,'eligible count')
 const user=new Set<number>(),active=new Map<number,any>()
 let peak=0,opened=0,closed=0
 for(const e of events){
  check(e.runId===id,'event identity')
  if(e.event==='baseline')for(const n of e.pageIds)user.add(n)
  if(e.event==='opened'){
   check(!active.has(e.pageId)&&!user.has(e.pageId)&&[...active.values()].every(v=>v.sourceId===e.sourceId&&v.purpose!==e.purpose),'tab ownership or concurrency')
   active.set(e.pageId,e);opened++;peak=Math.max(peak,active.size)
  }
  if(e.event==='closed'){
   check(!user.has(e.pageId)&&active.get(e.pageId)?.sourceId===e.sourceId,'unsafe close')
   active.delete(e.pageId);closed++
  }
  check(e.event!=='CLEANUP_UNVERIFIED'&&e.owned===active.size,'unverified cleanup')
 }
 for(const row of rows){
  const own=events.filter(e=>e.sourceId===row.sourceId)
  check(JSON.stringify(own.filter(e=>e.event==='opened').map(e=>e.pageId))===JSON.stringify(row.openedTabIds)&&
   JSON.stringify(own.filter(e=>e.event==='closed').map(e=>e.pageId))===JSON.stringify(row.closedTabIds),'event reconciliation '+row.sourceId)
 }
 check(plan.plannedSources.every((k:string)=>byId.has(k)),'unknown planned portal')
 check(events[0]?.event==='baseline'&&peak<=2&&!active.size&&opened===closed,'lifecycle')
 const last=memory.at(-1)
 check(memory[0]?.phase==='before'&&last?.phase==='after'&&memory.every((m:any)=>m.runId===id&&m.node.rss>0&&m.node.heapUsed>0&&m.chromeAll?.workingSet>0&&m.remainingAgentOwnedTabs===0&&m.peakAgentOwnedTabs<=2&&!m.unhandledCleanupErrors),'memory telemetry')
 check(last?.openedTabs===opened&&last.closedTabs===closed&&last.peakAgentOwnedTabs===peak,'tab totals')
 const db=new DatabaseSync(resolve(root,'job_scraper/vacancies.sqlite'),{readOnly:true})
 const obs=db.prepare('SELECT internalVacancyId,discoveryStatus FROM vacancy_observations WHERE runId=?').all(id)
 const index=new Map(obs.map(o=>[o.internalVacancyId,o.discoveryStatus]))
 const counts=new Map<string,number>(),seen=new Set(),unique=new Map<string,Map<string,string>>()
 const stream=createWriteStream(file('raw-vacancy-cards.json'))
 stream.write('{"runId":'+JSON.stringify(id)+',"cards":[')
 let count=0
 if(existsSync(file('cards.jsonl')))for await(const line of createInterface({input:createReadStream(file('cards.jsonl'))})){
  const c=JSON.parse(line)
  check(c.runId===id&&byId.has(c.sourceId)&&index.has(c.internalVacancyId)&&index.get(c.internalVacancyId)===c.discoveryStatus,'card mapping '+count)
  counts.set(c.sourceId,(counts.get(c.sourceId)??0)+1)
  seen.add(c.internalVacancyId)
  if(!unique.has(c.sourceId))unique.set(c.sourceId,new Map())
  unique.get(c.sourceId)!.set(c.internalVacancyId,c.discoveryStatus)
  if(!stream.write((count++?',':'')+line))await once(stream,'drain')
 }
 stream.end(']}');await once(stream,'finish')
 db.close()
 check(index.size===seen.size&&count===results.totals.rawCards&&count===results.totals.saved,'database totals')
 for(const key of [...expected,...plan.channels]){
  const r=byId.get(key)
  if(!r){issues.push('missing '+key);continue}
  const opening=events.filter(e=>e.sourceId===key&&e.event==='opened')
  check(opening.length>0&&r.executionStatus!=='NOT_ATTEMPTED','not attempted '+key)
  check(memory.some((m:any)=>m.phase===key)&&!r.remainingOwnedTabs.length&&opening.length===r.openedTabIds.length&&opening.length===r.closedTabIds.length,'cleanup '+key)
  check((counts.get(key)??0)===r.recordsSaved&&r.rawCardsCount===r.recordsSaved,'saved '+key)
  const status=[...(unique.get(key)?.values()??[])]
  check(r.newRecords===status.filter(v=>v==='NEW').length&&r.existingRecords===status.filter(v=>v==='OLD').length&&r.unknownRecords===status.filter(v=>v==='UNKNOWN').length,'novelty '+key)
  if(r.executionStatus.startsWith('SEARCHED_')){
   check(r.actualUrlOpened&&r.finalUrl&&r.pagesVisited&&r.searchEvidence.length&&!r.skippedQueries.length&&r.plannedQueries.every((q:string)=>r.executedQueries.includes(q)),'missing proof '+key)
   if(r.executionStatus==='SEARCHED_WITH_RESULTS')check(r.recordsSaved>0||(/POSTS|FEED/.test(key)&&r.searchEvidence.some((e:any)=>e.count>0)),'no results '+key)
   if(r.executionStatus==='SEARCHED_NO_MATCH'){
    const evidence=r.searchEvidence
    check(r.plannedQueries.length&&r.plannedQueries.every((q:string)=>evidence.some((x:any)=>x.query===q&&x.url&&(x.empty||x.action==='local'&&x.count===0&&evidence.some((p:any)=>p.total>0&&p.total===x.catalogSize||p.empty&&x.catalogSize===0)))),'unproven empty '+key)
   }
  }else check(r.errorReason,'unexplained '+key)
 }
 const report=JSON.parse(readFileSync(resolve(dir,'../'+id+'.json'),'utf8'))
 check(report.runId===id&&report.records.length===index.size&&report.metrics.uniqueVacancies===index.size,'report totals')
 check(report.dailyList.length===(report.dailyChatPages.join('\n').match(/^\d+\. /gm)??[]).length,'chat rows')
 for(const ext of ['json','md'])copyFileSync(resolve(dir,'../'+id+'.'+ext),file('unified-search-results.'+ext))
 const fmt=(v:any)=>String(v??'').replace(/[|\r\n]/g,' ').slice(0,290)
 const coverage=['# Source coverage',id,'','| ID | Source | Status | Queries | Pages | Saved | Reason |','|---|---|---|---|---|---|---|']
 for(const row of rows){
  const def=registry.find(r=>r.sourceId===row.sourceId)
  coverage.push('| '+[row.sourceId,def?.companyName??row.sourceId,row.executionStatus,row.executedQueries.join(', '),row.pagesVisited,row.recordsSaved,row.errorReason??def?.evidence.join(' ')].map(fmt).join(' | ')+' |')
 }
 writeFileSync(file('source-coverage-report.md'),coverage.join('\n')+'\n')
 const summary={runId:id,status:issues.length?'FAIL':'PASS',issues,expected:expected.length,attempted:results.totals.attempted,rawCards:count,unique:seen.size,opened,closed,peak,remaining:active.size}
 writeFileSync(file('acceptance-verification.json'),JSON.stringify(summary,null,2))
 console.log(JSON.stringify(summary))
 return summary
}
if(process.argv[1]?.endsWith('verify-scrape.ts')){
 const id=process.argv[2]
 const root=resolve(import.meta.dirname,'../../..')
 const acceptance=/^scrape-\d+-[\da-f]+$/.test(id)&&existsSync(resolve(root,'job_scraper/runs',id,'browser.json'))
 const result=acceptance?(await import('./verify-extraction.ts')).verifyExtraction([id],false):await verify(root,id)
 if(acceptance){
  console.log({mode:'CORPORATE_ACCEPTANCE',...result})
  writeFileSync(resolve(root,'job_scraper/runs',id,'acceptance-verification.json'),JSON.stringify(result,null,2))
 }
 if(result.issues.length)process.exitCode=1
}
