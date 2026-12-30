import {DatabaseSync} from 'node:sqlite'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
export function verifyExtraction(ids:string[],output=true){
if(!ids.length)throw Error('Provide acceptance run IDs or a production run ID')
const issues:string[]=[],results:any[]=[]
for(const id of ids){
 if(!/^[\w-]+$/.test(id))throw Error('Invalid run')
 const dir=resolve('job_scraper/runs',id)
 const acceptance=existsSync(resolve(dir,'browser.json'))
 const root=acceptance?dir:process.cwd()
 const db=new DatabaseSync(resolve(root,'job_scraper/vacancies.sqlite'),{readOnly:true})
 const read=(name:string)=>readFileSync(resolve(dir,name),'utf8')
 const plan=JSON.parse(read(acceptance?'plan.json':'source-execution-plan.json'))
 if(plan.sourceFilePath&&createHash('sha256').update(readFileSync(plan.sourceFilePath)).digest('hex')!==plan.sourceFileHash)issues.push('Source hash changed')
 const log=read(acceptance?'tabs.jsonl':'browser-tab-lifecycle.jsonl').trim().split('\n').map(x=>JSON.parse(x))
 const events=(action:string)=>log.filter(e=>e.event===action)
 const opened=events('opened'),closed=events('closed')
 const user=new Set<number>(events('baseline').flatMap(e=>e.pageIds))
 const active=new Map<number,any>()
 if(!events('baseline').length)issues.push('No inventory '+id)
 for(const e of log){
  if(e.event==='opened'){
   if(user.has(e.pageId)||active.has(e.pageId)||[...active.values()].some(p=>p.purpose===e.purpose||p.sourceId!==e.sourceId))issues.push('Tab ownership '+id)
   active.set(e.pageId,e)
  }else if(e.event==='closed'&&!active.delete(e.pageId))issues.push('Unowned closure '+id)
 }
 const remaining=opened.filter(e=>!closed.some(c=>c.pageId===e.pageId))
 if(remaining.length||log.some(e=>e.owned>2||e.event==='CLEANUP_UNVERIFIED'))issues.push('Tab cleanup '+id)
 const path=resolve(root,'job_scraper/runs',id)
 const report=JSON.parse(readFileSync(path+'.json','utf8'))
 const html=readFileSync(path+'.html','utf8'),md=readFileSync(path+'.md','utf8')
 const chat=report.allChatPages.join('\n')
 const mdRows=md.split(/^\d+\. /m).slice(1)
 const lines=chat.split(/^\d+\. /m).slice(1)
 const rows=db.prepare('SELECT o.internalVacancyId,o.payload,v.payload current FROM vacancy_observations o JOIN vacancies v USING(internalVacancyId) WHERE runId=?').all(id).map(o=>JSON.parse(String(acceptance?o.current:o.payload)))
 if(rows.length!==report.records.length||lines.length!==rows.length)issues.push('Report count '+id)
 const evidence=acceptance?JSON.parse(read('browser.json')):Array.from(new Set(rows.map(r=>r.sourceId)),sourceId=>({sourceId,attempts:[],pages:[]}))
 for(const ev of evidence){
  const selected=rows.filter(r=>r.sourceId===ev.sourceId)
  const seen=new Set(ev.pages.flatMap((p:any)=>p.cards?.map((c:any)=>c.url||c.cardId||c.raw)||[]))
  if(acceptance&&seen.size!==selected.length)issues.push('Discovery count mismatch '+ev.sourceId+' '+seen.size+' vs '+selected.length)
  for(const url of seen)if(!selected.some(r=>[r.originalUrl,r.vacancyUrl,r.url,r.cardId,r.rawCardText].includes(url)))issues.push('Lost card '+url)
  const attempts=ev.attempts
  const samples:any[]=[]
  let rendered=0
  for(const r of selected){
   const index=report.records.findIndex((item:any)=>item.internalVacancyId===r.internalVacancyId)
   const item=report.records[index],line=lines[index]||''
   const article=html.split('data-id="'+r.internalVacancyId+'"')[1]?.split('</article>')[0]||''
   const esc=(x:string)=>x.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
   const plain=(v:string)=>v.replace(/\\([\\*_[\]<>#|])/g,'$1').replace(/\s+/g,' ')
   const link=r.canonicalUrl?.replaceAll('(','%28').replaceAll(')','%29')
   const summary=plain(r.descriptionSummary||'')
   const checks={record:!!item&&!!line&&!!article,
    description:!r.descriptionRaw||!!summary&&item?.descriptionRaw===r.descriptionRaw&&article.includes(esc(r.descriptionRaw))&&plain(line).includes(summary)&&plain(mdRows[index]||'').includes(summary),
    url:!link||item?.canonicalUrl===r.canonicalUrl&&article.includes('href="'+esc(r.canonicalUrl)+'"')&&mdRows[index]?.includes(']('+link+')')&&line.includes(']('+link+')')}
   if(Object.values(checks).every(Boolean))rendered++
   else issues.push('Report mismatch '+r.internalVacancyId+' '+JSON.stringify(checks))
   const a=attempts.find((a:any)=>a.id===r.internalVacancyId&&a.result)
   if(a){
    const proof={...checks,card:seen.has(a.url),opened:opened.some(e=>e.pageId===a.pageId&&e.purpose==='detail'),confirmed:a.result.extractionEvidence.titleConfirmed&&a.result.extractionEvidence.employerConfirmed,
     db:a.savedId===a.id&&a.result.descriptionRaw.split('\n© ЯндексУсловия использования')[0].replace(/^Позвонить \(\+[^\n]+\n/gm,'').trim()===r.descriptionRaw&&!!r.descriptionRaw&&a.result.canonicalUrl===r.canonicalUrl&&r.directUrlStatus==='VERIFIED',closed:closed.some(e=>e.pageId===a.pageId)}
    if(!Object.values(proof).every(Boolean))issues.push('Browser mismatch '+a.id)
    samples.push({id:a.id,title:a.title,url:r.canonicalUrl,length:r.descriptionRaw?.length,proof,chat:line})
   }
  }
  const count=(fn:any)=>selected.filter(fn).length
  const metrics={totalDiscovered:acceptance?seen.size:selected.length,totalCorporateVacancies:count((r:any)=>!['linkedin','hh'].includes(r.source)),detailsAttempted:acceptance?attempts.length:opened.filter(e=>e.purpose==='detail'&&e.sourceId===ev.sourceId).length,descriptionsExtracted:count((r:any)=>r.descriptionRaw),directUrlsVerified:count((r:any)=>r.directUrlStatus==='VERIFIED'),savedToDatabase:selected.length,renderedInReport:rendered,pendingEnrichment:count((r:any)=>!r.descriptionRaw),extractionFailed:acceptance?attempts.filter((a:any)=>a.error).length:count((r:any)=>!!r.detailError),remainingAgentTabs:remaining.filter(e=>e.sourceId===ev.sourceId).length}
  results.push({id,domain:ev.domain||ev.sourceId,metrics,samples,error:ev.pages.find((p:any)=>p.reason)?.detail||ev.error||(!selected.length?'NO_CONFIRMED_CARDS':null),failures:attempts.filter((a:any)=>a.error)})
 }
 db.close()
}
// Each observation belongs to one run. Keep retry evidence separate from unique counts.
const totals:Record<string,number>={}
for(const r of results)for(const [key,n] of Object.entries(r.metrics))totals[key]=(totals[key]||0)+Number(n)
const verifiedDomains=new Set(results.filter(r=>r.samples.some((s:any)=>Object.values(s.proof).every(Boolean))).map(r=>r.domain)).size
const status=issues.length?'FAIL':verifiedDomains<5||totals.pendingEnrichment||results.some(r=>r.error)||totals.directUrlsVerified<totals.totalDiscovered?'PARTIAL':'PASS'
if(output)writeFileSync('live-acceptance-results.json',JSON.stringify({status,issues,verifiedDomains,totals,results},null,2))
if(output)writeFileSync('source-quality-matrix.md',['# Проверка источников','','Числа отражают наблюдаемые карточки. При ошибке источника ноль наблюдений не подтверждает отсутствие вакансий. Контрольные выборки ограничены одной успешной проверкой на портал.','','Запуски '+ids.join(', '),'', '|Domain|'+Object.keys(totals).join('|')+'|Reason|','|---|'+'---|'.repeat(Object.keys(totals).length+1),...results.map(r=>'|'+r.domain+'|'+Object.values(r.metrics).join('|')+'|'+(r.error||r.failures[0]?.error||'')+'|')].join('\n'))
return {status,verifiedDomains,totals,issues}
}
if(process.argv[1]?.endsWith('verify-extraction.ts')){
 const result=verifyExtraction(process.argv.slice(2))
 console.log(result)
 if(result.issues.length)process.exitCode=1
}
