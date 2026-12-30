import {readFileSync,writeFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {cleanDescription} from './job-detail.ts'
import {hash,VacancyStore} from './vacancy-store.ts'
import {assessCollected} from './persistent-search.ts'
import {contract} from './vacancy-contract.ts'
const output='vacancy-enrichment-report.json'
const report=JSON.parse(readFileSync(output,'utf8'))
if(report.tabs.cleanupStatus!=='VERIFIED')throw Error('Unverified cleanup')
const baseline=new DatabaseSync(report.backup,{readOnly:true})
const store=new VacancyStore('job_scraper/vacancies.sqlite')
const db=store.db
const before=db.prepare('SELECT payload FROM vacancies WHERE internalVacancyId=?')
const errors:string[]=[]
const original=baseline.prepare('SELECT * FROM vacancies').all()
const get=db.prepare('SELECT * FROM vacancies WHERE internalVacancyId=?')
const prior=new Map(original.map(row=>[row.internalVacancyId,row]))
const checks=()=>{
 for(const [id,row] of prior){
  const updated=get.get(id)
  if(!updated||row.firstSeenAt!==updated.firstSeenAt){errors.push('Missing or altered firstSeenAt '+id);continue}
  const old=JSON.parse(String(row.payload)),current=JSON.parse(String(updated.payload))
  for(const k of Object.keys(old)){
   if(old[k]!=null&&old[k]!==''&&(!Array.isArray(old[k])||old[k].length)&&
    (current[k]==null||current[k]===''||Array.isArray(current[k])&&!current[k].length))errors.push('Lost '+id+' '+k)
  }
 }
}
try{
 db.exec('BEGIN IMMEDIATE')
 const latest=new Map<string,any>()
 for(const a of report.attempts)latest.set(a.id,a)
 for(const entry of report.records){
  const a=latest.get(entry.id)
  const r=JSON.parse(String(before.get(entry.id)!.payload))
  if(!a)continue
  const observation=r.extractionEvidence
  if(a.error){r.detailError=a.error;r.detailAttempted=true;entry.reason=r.descriptionRaw?'PARTIAL_DESCRIPTION':'EXTRACTION_FAILED'}
  if(!a.error){
   if(!r.descriptionRaw||r.descriptionRaw.length!==(a.cleanedLength??a.length)||r.canonicalUrl!==a.resolved&&r.resolvedUrl!==a.resolved)throw Error('Detail mismatch '+entry.id)
   if(observation?.method==='JobPosting'&&/общем портале/i.test(r.company)&&observation.company==='rakuten'){
    r.sourceCompany=r.company
    r.company='Rakuten'
    r.sourceName=r.sourceCompany
   }
   entry.reason='ENRICHED'
   const cleaned=cleanDescription(r.descriptionRaw)
   if(cleaned&&cleaned!==r.descriptionRaw){
    a.cleanedLength=cleaned.length
    r.descriptionRaw=cleaned
    r.descriptionText=cleaned
    r.descriptionHash=hash(cleaned)
    db.prepare('INSERT OR IGNORE INTO vacancy_versions VALUES(?,?,?,?,?)').run(entry.id,r.descriptionHash,cleaned,r.lastSeenAt,a.runId)
   }
   if(/(?:\.\.\.|…)\s*$/.test(r.descriptionRaw)){
    a.reviewReason='POSSIBLY_TRUNCATED'
    entry.reason='PARTIAL_DESCRIPTION'
    r.enrichmentStatus='PENDING'
    r.detailError=a.reviewReason
    db.prepare("UPDATE enrichment_queue SET status='PENDING',error=? WHERE internalVacancyId=?").run(a.reviewReason,entry.id)
   }
  }
  if(!a.error&&r.descriptionRaw){
   const facts=assessCollected(r)
   for(const k of ['requirements','responsibilities','requiredSkills','technologyStack','remotePolicy','datePosted','location','mandatoryRequirements'])if(!r[k]?.length&&facts[k]?.length)r[k]=facts[k]
   if(facts.fitScore!=null&&r.requirements?.length&&facts.fitScore!==r.fitScore){
    for(const k of ['fitScore','skillMatching','scoreBreakdown','matches','gaps'])if(facts[k]!=null&&(!Array.isArray(facts[k])||facts[k].length))r[k]=facts[k]
    const assessed=contract({...facts,matchedSkills:null,missingSkills:null})
    if(assessed.matchedSkills)r.matchedSkills=assessed.matchedSkills
    if(assessed.missingSkills)r.missingSkills=assessed.missingSkills
    db.prepare('INSERT OR IGNORE INTO vacancy_assessments VALUES(?,?,?,?)').run(entry.id,a.runId,hash(r.scoreBreakdown),JSON.stringify(r))
   }
  }
  const value=JSON.stringify(contract(r))
  db.prepare('UPDATE vacancies SET payload=? WHERE internalVacancyId=?').run(value,entry.id)
  db.prepare('UPDATE vacancy_observations SET payload=? WHERE runId=? AND internalVacancyId=?').run(value,a.runId,entry.id)
 }
 checks()
 const after=db.prepare('SELECT count(*) n FROM vacancies').get()!.n
 const integrity=db.prepare('PRAGMA integrity_check').get()!.integrity_check
 if(errors.length||after!==original.length||integrity!=='ok')throw Error('Integrity failure '+errors.join(', '))
 db.exec('COMMIT')
 const rows=report.records.map((r:any)=>JSON.parse(String(before.get(r.id)!.payload)))
 const missingAfter=Object.fromEntries(['descriptionRaw','canonicalUrl','sourceName','fitScore'].map(k=>[k,rows.filter((r:any)=>r[k]==null||r[k]==='').length]))
 const summary:any={}
 for(const entry of report.records)summary[entry.reason]=(summary[entry.reason]||0)+1
 const runs=[...new Set<string>(report.attempts.map((a:any)=>a.runId))]
 const events=runs.flatMap(id=>readFileSync('job_scraper/runs/'+id+'.jsonl','utf8').trim().split('\n').map(line=>JSON.parse(line)))
 const opened=events.filter(e=>e.event==='opened')
 const remaining=opened.filter(e=>!events.some(v=>v.event==='closed'&&v.runId===e.runId&&v.pageId===e.pageId))
 if(remaining.length||events.some(e=>e.owned>2))throw Error('Unverified ownership')
 store.writeViewer('.')
 const html=readFileSync('job_scraper/vacancies.html','utf8')
 const articles=new Map(html.split('<article data-id="').slice(1).map(s=>[s.split('"')[0],s.split('</article>')[0]]))
 const esc=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
 for(const row of db.prepare('SELECT * FROM vacancies').iterate()){
  const r=contract(JSON.parse(String(row.payload))),article=articles.get(String(row.internalVacancyId))
  if(!article||r.descriptionRaw&&!article.includes(esc(r.descriptionRaw))||r.canonicalUrl&&!article.includes('href="'+esc(r.canonicalUrl)+'"'))errors.push('Lost viewer evidence '+row.internalVacancyId)
 }
 const result={enrichmentRuns:runs,detailsAttempted:opened.length,remainingAgentTabs:remaining.length,backup:report.backup,before:original.length,after,integrity,errors,missingAfter,viewerRows:articles.size,firstSeenCompared:prior.size}
 writeFileSync('database-integrity-report.json',JSON.stringify(result,null,2))
 writeFileSync(output,JSON.stringify({...report,summary},null,2))
 console.log(summary,result)
 if(errors.length)process.exitCode=1
}finally{baseline.close();store.close()}
