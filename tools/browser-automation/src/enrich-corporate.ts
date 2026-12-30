import {readFileSync,writeFileSync,appendFileSync,existsSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {PersistentSearch,assessCollected} from './persistent-search.ts'
import {contract} from './vacancy-contract.ts'
import {BrowserTabManager} from './browser-tab-manager.ts'
import {connectedClient} from './connected.ts'
import {direct,extract,batches} from './job-detail.ts'
const audit=JSON.parse(readFileSync('corporate-source-results.json','utf8'))
if(!audit.summary.backup||!existsSync(audit.summary.backup))throw Error('Verified backup required')
const old=new DatabaseSync(audit.summary.backup,{readOnly:true})
const runId='enrich-'+Date.now(),session=new PersistentSearch('.',runId,{mode:'ENRICHMENT'})
const db=session.store.db,client=connectedClient(),tabs=new BrowserTabManager(client,runId,e=>appendFileSync('job_scraper/runs/'+runId+'.jsonl',JSON.stringify(e)+'\n'))
const out='vacancy-enrichment-report.json'
const previous=existsSync(out)?JSON.parse(readFileSync(out,'utf8')):null
const attempts:any[]=previous?.backup===audit.summary.backup?previous.attempts:[]
const records:any[]=[]
const load=db.prepare('SELECT * FROM vacancies WHERE internalVacancyId=?')
const update=db.prepare('UPDATE vacancies SET payload=? WHERE internalVacancyId=?')
const persist=()=>writeFileSync(out,JSON.stringify({runId,backup:audit.summary.backup,tabs:tabs.metrics(),attempts,records},null,2))
try{
 db.exec('BEGIN IMMEDIATE')
 try{
  for(const {id} of audit.records){
   const row=load.get(id)!
   const v=JSON.parse(String(row.payload))
   const current=contract({...v,firstSeenAt:row.firstSeenAt,lastSeenAt:row.lastSeenAt})
   if(v.descriptionRaw){
    const facts=assessCollected(v)
    for(const key of ['requirements','responsibilities','requiredSkills','technologyStack','fitScore','skillMatching','scoreBreakdown','fitScoreStatus']){
     if((v[key]==null||Array.isArray(v[key])&&!v[key].length)&&facts[key]!=null)current[key]=facts[key]
    }
   }
   const enriched=contract(current)
   for(const [k,value] of Object.entries(v))if(value!=null&&value!==''&&enriched[k]==null)enriched[k]=value
   update.run(JSON.stringify(enriched),id)
   const reason=v.descriptionRaw&&v.enrichmentStatus==='PENDING'?'PENDING':v.descriptionRaw?'HAS_DESCRIPTION':!direct(v.canonicalUrl,current.sourceListingUrl)?'DIRECT_URL_UNAVAILABLE':v.relevanceStatus==='REJECTED'?'OUTSIDE_TARGET':'PENDING'
   records.push({id,reason,source:current.sourceDomain})
  }
  db.exec('COMMIT')
 }catch(e){db.exec('ROLLBACK');throw e}
 persist()
 if(process.env.SCRAPE_CONNECTED==='1'){
  await tabs.start()
  const pending=records.filter(r=>(r.reason==='PENDING'||r.reason==='OUTSIDE_TARGET'&&process.argv.includes('--include-rejected'))&&!attempts.some(a=>a.id===r.id&&!a.error&&!a.reviewReason))
  if(process.argv.includes('--unattempted')){
   for(const r of [...pending])if(attempts.some(a=>a.id===r.id))pending.splice(pending.indexOf(r),1)
  }
  if(process.argv.includes('--retry-transient')){
   for(const r of [...pending]){
    const a=attempts.filter(a=>a.id===r.id).at(-1)
    if(!a?.reviewReason&&!/context.*destroyed|navigation|Похожие вакансии|timeout/i.test(a?.error||''))pending.splice(pending.indexOf(r),1)
   }
  }
  pending.sort((a,b)=>Number(b.source?.endsWith('.ru')||b.source==='team.vk.company')-Number(a.source?.endsWith('.ru')||a.source==='team.vk.company')||String(a.source).localeCompare(String(b.source)))
  for(const batch of batches(pending,5))for(const r of batch){
   tabs.check()
   const card=JSON.parse(String(load.get(r.id)!.payload))
   tabs.sourceId=card.sourceId
   const a:any={id:r.id,runId,url:card.canonicalUrl}
   attempts.push(a)
   try{
    await tabs.detail(card.canonicalUrl,async page=>{
     a.pageId=page
     const detail=await extract(client,page,card)
     if(!detail.canonicalUrl)throw Error('DIRECT_URL_UNAVAILABLE')
     const saved=session.save({...card,...detail,internalVacancyId:r.id},'enrichment')
     if(saved!==r.id)throw Error('Identity changed')
     a.length=detail.descriptionRaw.length
     a.resolved=detail.resolvedUrl
     r.reason='ENRICHED'
    })
   }catch(e){a.error=String(e);r.reason='EXTRACTION_FAILED';session.store.detailFailure(runId,r.id,a.error)}
   finally{persist()}
  }
 }
}finally{
 try{await tabs.cleanup()}finally{
  process.stdin.pause()
  session.store.finish(runId,attempts.filter(a=>a.error))
  session.store.writeViewer('.')
  persist()
  const errors:string[]=[]
  for(const row of old.prepare('SELECT * FROM vacancies').iterate()){
   const v=load.get(row.internalVacancyId)
   if(!v||row.firstSeenAt!==v.firstSeenAt){errors.push(String(row.internalVacancyId));continue}
   const before=JSON.parse(String(row.payload)),after=JSON.parse(String(v.payload))
   for(const k of Object.keys(before))if(before[k]!=null&&before[k]!==''&&(!Array.isArray(before[k])||before[k].length)&&(after[k]==null||after[k]===''||Array.isArray(after[k])&&!after[k].length))errors.push(row.internalVacancyId+' '+k)
  }
  const count=db.prepare('SELECT count(*) n FROM vacancies').get()!.n
  const integrity=db.prepare('PRAGMA integrity_check').get()!.integrity_check
  const result={backup:audit.summary.backup,before:audit.summary.total,after:count,integrity,errors,missingAfter:Object.fromEntries(['sourceName','descriptionRaw','canonicalUrl','fitScore'].map(k=>[k,records.filter(r=>JSON.parse(String(load.get(r.id)!.payload))[k]==null).length]))}
  writeFileSync('database-integrity-report.json',JSON.stringify(result,null,2))
  console.log(result)
  if(errors.length||count!==audit.summary.total||integrity!=='ok')process.exitCode=1
  old.close();session.close()
 }
}
