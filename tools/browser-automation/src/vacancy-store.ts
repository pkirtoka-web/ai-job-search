import {contract} from './vacancy-contract.ts'
import {direct} from './job-detail.ts'
import {registryHtml,sections} from './registry.ts'
import { DatabaseSync } from 'node:sqlite'
import { calendarDay } from './report-dates.ts'
import { renderDailyChat } from './chat-report.ts'
import { showInDailyList } from './recommendations.ts'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

export const hash = (v: unknown) => createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex')
export const normalize = (v: any) => String(v ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
export function identity(r: any) {
  const supplied = r.canonicalUrl ?? r.resolvedUrl ?? r.canonicalJobUrl ?? r.jobUrl ?? r.vacancyUrl ?? r.url ?? r.originalUrl ?? null
  const source = /^https?:\/\/(?:[\w-]+\.)*hh\.ru\//i.test(supplied ?? '') || /^(hh|HH)/.test(r.source ?? r.channel ?? '') ? 'hh' : /^https?:\/\/(?:[\w-]+\.)*linkedin\.com\//i.test(supplied ?? '') || /linkedin/i.test(r.source ?? r.channel ?? r.discoveryChannel ?? '') ? 'linkedin' : r.source ?? 'career'
  const externalVacancyId = source==='career'&&r.externalVacancyId&&r.sourceId?String(r.externalVacancyId).startsWith(r.sourceId+':')?r.externalVacancyId:r.sourceId+':'+r.externalVacancyId:r.externalVacancyId ?? (source==='career'?null:supplied?.match(/(?:vacancy|jobs\/view)\/[^/?]*?(\d+)(?:[/?]|$)/)?.[1] ?? null)
  let canonicalUrl = r.directUrlStatus==='DIRECT_URL_UNAVAILABLE'?null:direct(supplied,r.sourceListingUrl||r.sourceEvidence?.searchUrl)
  if(externalVacancyId && source==='hh' && !canonicalUrl)canonicalUrl=`https://hh.ru/vacancy/${externalVacancyId}`
  if(externalVacancyId && source==='linkedin' && !canonicalUrl)canonicalUrl=`https://www.linkedin.com/jobs/view/${externalVacancyId}`
  return { source, externalVacancyId: externalVacancyId == null ? null : String(externalVacancyId), canonicalUrl, supplied }
}

export class VacancyStore {
 db: DatabaseSync
 constructor(path: string) {
  mkdirSync(dirname(path),{recursive:true}); this.db=new DatabaseSync(path)
  this.db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
   CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY, appliedAt TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS search_runs(runId TEXT PRIMARY KEY, startedAt TEXT, importedAt TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL, config TEXT NOT NULL, errors TEXT NOT NULL DEFAULT '[]');
   CREATE TABLE IF NOT EXISTS vacancies(internalVacancyId TEXT PRIMARY KEY, identityKey TEXT UNIQUE NOT NULL, identityStatus TEXT NOT NULL, fingerprint TEXT NOT NULL, firstSeenAt TEXT, lastSeenAt TEXT, seenCount INTEGER NOT NULL DEFAULT 0, importedAt TEXT NOT NULL, payload TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS vacancy_sources(sourceKey TEXT PRIMARY KEY, internalVacancyId TEXT NOT NULL REFERENCES vacancies, source TEXT NOT NULL, externalVacancyId TEXT, canonicalUrl TEXT, originalUrl TEXT, evidence TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS source_external ON vacancy_sources(source,externalVacancyId);
   CREATE INDEX IF NOT EXISTS source_url ON vacancy_sources(canonicalUrl);
   CREATE TABLE IF NOT EXISTS vacancy_observations(runId TEXT NOT NULL REFERENCES search_runs, internalVacancyId TEXT NOT NULL REFERENCES vacancies, discoveryStatus TEXT NOT NULL, changeStatus TEXT NOT NULL, observedAt TEXT, source TEXT, query TEXT, payload TEXT NOT NULL, PRIMARY KEY(runId,internalVacancyId));
   CREATE TABLE IF NOT EXISTS vacancy_versions(internalVacancyId TEXT NOT NULL REFERENCES vacancies, descriptionHash TEXT NOT NULL, descriptionRaw TEXT NOT NULL, observedAt TEXT, runId TEXT NOT NULL, PRIMARY KEY(internalVacancyId,descriptionHash));
   CREATE TABLE IF NOT EXISTS vacancy_assessments(internalVacancyId TEXT NOT NULL REFERENCES vacancies, runId TEXT NOT NULL, assessmentHash TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(internalVacancyId,runId,assessmentHash));
   CREATE TABLE IF NOT EXISTS opportunity_leads(leadId TEXT NOT NULL, runId TEXT NOT NULL REFERENCES search_runs, payload TEXT NOT NULL, PRIMARY KEY(leadId,runId));
   CREATE TABLE IF NOT EXISTS enrichment_queue(internalVacancyId TEXT PRIMARY KEY REFERENCES vacancies, status TEXT NOT NULL DEFAULT 'PENDING', attempts INTEGER NOT NULL DEFAULT 0, error TEXT);
   CREATE TABLE IF NOT EXISTS identity_reviews(internalVacancyId TEXT NOT NULL, candidateId TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'NEEDS_REVIEW', PRIMARY KEY(internalVacancyId,candidateId));
   CREATE TABLE IF NOT EXISTS run_baseline(runId TEXT NOT NULL REFERENCES search_runs, internalVacancyId TEXT NOT NULL, PRIMARY KEY(runId,internalVacancyId));
   CREATE TABLE IF NOT EXISTS baseline_state(runId TEXT NOT NULL,internalVacancyId TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(runId,internalVacancyId));
   CREATE TABLE IF NOT EXISTS discovery_evidence(runId TEXT NOT NULL,internalVacancyId TEXT NOT NULL,evidenceHash TEXT NOT NULL,query TEXT,source TEXT,evidence TEXT NOT NULL, PRIMARY KEY(runId,internalVacancyId,evidenceHash));
   INSERT OR IGNORE INTO schema_migrations VALUES(1,datetime('now'));`)
 }
 begin(runId: string, config: any={}, startedAt: string|null=new Date().toISOString(), kind='LIVE') {
  this.db.exec('BEGIN IMMEDIATE'); try {
   const inserted=this.db.prepare('INSERT OR IGNORE INTO search_runs(runId,startedAt,importedAt,kind,status,config) VALUES(?,?,?,?,?,?)').run(runId,startedAt,new Date().toISOString(),kind,'RUNNING',JSON.stringify(config)).changes
   if(inserted)this.db.prepare('INSERT INTO run_baseline SELECT ?,internalVacancyId FROM vacancies').run(runId)
   if(inserted && kind==='LIVE')this.db.prepare("INSERT INTO baseline_state SELECT ?,internalVacancyId,json_object('descriptionHash',json_extract(payload,'$.descriptionHash'),'applicationStatus',json_extract(payload,'$.applicationStatus'),'availabilityStatus',json_extract(payload,'$.availabilityStatus')) FROM vacancies").run(runId)
   this.db.exec('COMMIT')
  }catch(e){this.db.exec('ROLLBACK');throw e}
 }
 save(runId: string, input: any, observedAt: string|null=new Date().toISOString(), query='') {
  this.db.exec('BEGIN IMMEDIATE')
  try { const result=this.saveInside(runId,input,observedAt,query);this.db.exec('COMMIT');return result }catch(e){this.db.exec('ROLLBACK');throw e}
 }
 private saveInside(runId:string,r:any,observedAt:string|null,query:string) {
  const ident=identity(r), title=r.originalTitle ?? r.title ?? r.role ?? '', company=typeof r.company==='object'?r.company?.name:r.company ?? r.employer ?? r.sourceCompany ?? null
  const location=r.location || r.locations?.join(', ') || null
  const fingerprint=hash([normalize(company),normalize(title),normalize(location),normalize(r.employmentType)])
  const key=ident.externalVacancyId?`${ident.source}:${ident.externalVacancyId}`:ident.canonicalUrl?`url:${ident.canonicalUrl}`:r.confirmedEmployerVacancyId?`employer:${r.confirmedEmployerVacancyId}`:`unresolved:${ident.source}:${r.evidenceKey ? hash([r.evidenceKey,fingerprint]) : hash([runId,fingerprint,r.rawCardText ?? ''])}`
  let existing:any=ident.externalVacancyId?this.db.prepare('SELECT v.* FROM vacancies v JOIN vacancy_sources s USING(internalVacancyId) WHERE s.source=? AND s.externalVacancyId=?').get(ident.source,ident.externalVacancyId):null
  if(!existing && ident.canonicalUrl)existing=this.db.prepare('SELECT v.* FROM vacancies v JOIN vacancy_sources s USING(internalVacancyId) WHERE s.canonicalUrl=?').get(ident.canonicalUrl)
  if(!existing && r.confirmedEmployerVacancyId)existing=this.db.prepare("SELECT * FROM vacancies WHERE json_extract(payload,'$.confirmedEmployerVacancyId')=?").get(r.confirmedEmployerVacancyId)
  existing ??=this.db.prepare('SELECT * FROM vacancies WHERE identityKey=?').get(key)
  if(!existing&&r.evidenceKey&&!ident.externalVacancyId&&!ident.canonicalUrl)existing=this.db.prepare('SELECT * FROM vacancies WHERE identityKey=? AND fingerprint=?').get(`unresolved:${ident.source}:${r.evidenceKey}`,fingerprint)
  if(r.internalVacancyId){
   const target=this.db.prepare('SELECT * FROM vacancies WHERE internalVacancyId=?').get(r.internalVacancyId)
   if(target&&existing&&target.internalVacancyId!==existing.internalVacancyId)throw Error('Identity conflict, review required')
   existing??=target
  }
  const internalVacancyId=existing?.internalVacancyId ?? randomUUID(), previous=existing?JSON.parse(existing.payload):{}
  const descriptionRaw=r.descriptionRaw ?? r.descriptionText ?? r.description ?? null
  const descriptionHash=descriptionRaw?hash(descriptionRaw):previous.descriptionHash ?? null
  const clean=Object.fromEntries(Object.entries(r).filter(([,v])=>v!==null&&v!==undefined&&v!==''))
  let payload:any={...previous,...clean,internalVacancyId,...ident,originalTitle:title||previous.originalTitle,company:company??previous.company??null,location:location??previous.location??null,salary:r.salary??previous.salary??null,employmentType:r.employmentType??previous.employmentType??null,remotePolicy:r.remotePolicy??previous.remotePolicy??null,datePosted:r.datePosted??previous.datePosted??null,publicationDateRaw:r.publicationDateRaw??r.rawPublicationTimestamp??previous.publicationDateRaw??null,descriptionRaw:descriptionRaw||previous.descriptionRaw||null,descriptionSummary:r.descriptionSummary??previous.descriptionSummary??null,descriptionHash,skillMatching:r.skillMatching??previous.skillMatching??[],fitScore:Object.hasOwn(r,"fitScore")?r.fitScore:previous.fitScore??null,fitScoreStatus:r.fitScoreStatus??previous.fitScoreStatus??'NOT_SCORED',availabilityStatus:r.availabilityStatus??r.vacancyAvailabilityStatus??previous.availabilityStatus??'UNKNOWN',applicationStatus:r.applicationStatus??previous.applicationStatus??'UNKNOWN',relevanceStatus:r.relevanceStatus??r.relevance??previous.relevanceStatus??'UNKNOWN',enrichmentStatus:r.enrichmentStatus??(descriptionRaw?'COMPLETE':previous.enrichmentStatus??'PENDING'),sourceEvidence:r.sourceEvidence??r.provenance??r.evidence??r}
  for(const [k,v] of Object.entries(previous)){
   if(payload[k]==null||payload[k]===''||Array.isArray(payload[k])&&!payload[k].length)payload[k]=v
  }
  if(previous.descriptionRaw&&!descriptionRaw){
   for(const k of ['fitScore','fitScoreStatus','enrichmentStatus','skillMatching','extractionEvidence','directUrlStatus','canonicalUrl','resolvedUrl'])if(previous[k]!=null)payload[k]=previous[k]
  }
  if(descriptionRaw&&r.detailAttempted&&!r.detailError)delete payload.detailError
  if(descriptionRaw&&previous.descriptionHash!==descriptionHash){
   payload.descriptionSummary=r.descriptionSummary||null
   if(r.skillMatching?.length){payload.matchedSkills=null;payload.missingSkills=null}
  }
  if(r.directUrlStatus==='DIRECT_URL_UNAVAILABLE')payload.canonicalUrl=null
  if(ident.canonicalUrl&&previous.directUrlStatus==='DIRECT_URL_UNAVAILABLE'&&!r.directUrlStatus)payload.directUrlStatus='UNVERIFIED'
  const identityStatus=ident.externalVacancyId||payload.canonicalUrl||r.confirmedEmployerVacancyId?'RESOLVED':'IDENTITY_UNRESOLVED'
  const priorObservation:any=this.db.prepare('SELECT * FROM vacancy_observations WHERE runId=? AND internalVacancyId=?').get(runId,internalVacancyId)
  if(previous.applicationStatus && previous.applicationStatus!=='UNKNOWN' && ['UNKNOWN','APPLICATION_HISTORY_UNAVAILABLE'].includes(payload.applicationStatus))payload.applicationStatus=previous.applicationStatus
  if(previous.availabilityStatus && previous.availabilityStatus!=='UNKNOWN' && payload.availabilityStatus==='UNKNOWN')payload.availabilityStatus=previous.availabilityStatus
  const baseline=this.db.prepare('SELECT 1 FROM run_baseline WHERE runId=? AND internalVacancyId=?').get(runId,internalVacancyId)
  const discoveryStatus=priorObservation?.discoveryStatus ?? (identityStatus!=='RESOLVED'?'UNKNOWN':baseline?(existing.firstSeenAt?'OLD':'UNKNOWN'):r.historicalUncertain?'UNKNOWN':'NEW')
  let changeStatus=priorObservation?.changeStatus??'UNCHANGED'
  if(existing && !priorObservation){if(['CLOSED','ARCHIVED','REMOVED'].includes(previous.availabilityStatus)&&payload.availabilityStatus==='ACTIVE')changeStatus='REOPENED';else if(descriptionHash&&previous.descriptionHash&&descriptionHash!==previous.descriptionHash)changeStatus='UPDATED';else if(previous.availabilityStatus!==payload.availabilityStatus||previous.applicationStatus!==payload.applicationStatus)changeStatus='STATUS_CHANGED'}
  const baselinePayload=this.db.prepare('SELECT payload FROM baseline_state WHERE runId=? AND internalVacancyId=?').get(runId,internalVacancyId)?.payload
  if(baselinePayload){const old=JSON.parse(String(baselinePayload));changeStatus=['CLOSED','ARCHIVED','REMOVED'].includes(old.availabilityStatus)&&payload.availabilityStatus==='ACTIVE'?'REOPENED':old.descriptionHash&&descriptionHash&&old.descriptionHash!==descriptionHash?'UPDATED':old.availabilityStatus!==payload.availabilityStatus||old.applicationStatus!==payload.applicationStatus?'STATUS_CHANGED':'UNCHANGED'}
  const times=[existing?.firstSeenAt,observedAt].filter(Boolean).sort(), last=[existing?.lastSeenAt,observedAt].filter(Boolean).sort()
  if(existing&&r.internalVacancyId)times[0]=existing.firstSeenAt
  payload=contract({...payload,discoveryStatus,firstSeenAt:times[0]??null,lastSeenAt:last.at(-1)??null})
  const run:any=this.db.prepare('SELECT kind FROM search_runs WHERE runId=?').get(runId)
  this.db.prepare('INSERT INTO vacancies VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(internalVacancyId) DO UPDATE SET identityStatus=excluded.identityStatus,firstSeenAt=excluded.firstSeenAt,lastSeenAt=excluded.lastSeenAt,seenCount=excluded.seenCount,payload=excluded.payload').run(internalVacancyId,key,identityStatus,fingerprint,times[0]??null,last.at(-1)??null,(existing?.seenCount??0)+(priorObservation||run.kind==='IMPORT'?0:1),new Date().toISOString(),JSON.stringify(payload))
  const sourceKey=hash([internalVacancyId,ident.source,ident.externalVacancyId,ident.supplied??ident.canonicalUrl??r.evidenceKey??key])
  this.db.prepare('INSERT OR IGNORE INTO vacancy_sources VALUES(?,?,?,?,?,?,?)').run(sourceKey,internalVacancyId,ident.source,ident.externalVacancyId,ident.canonicalUrl,ident.supplied,JSON.stringify(payload.sourceEvidence))
  this.db.prepare('INSERT INTO vacancy_observations VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(runId,internalVacancyId) DO UPDATE SET payload=excluded.payload,changeStatus=excluded.changeStatus').run(runId,internalVacancyId,discoveryStatus,changeStatus,observedAt,ident.source,query,JSON.stringify(payload))
  this.db.prepare('INSERT OR IGNORE INTO discovery_evidence VALUES(?,?,?,?,?,?)').run(runId,internalVacancyId,hash([query,payload.sourceEvidence]),query,ident.source,JSON.stringify(payload.sourceEvidence))
  for(const url of new Set([r.url,r.originalUrl,r.resolvedUrl,r.vacancyUrl].filter(Boolean)))this.db.prepare('INSERT OR IGNORE INTO vacancy_sources VALUES(?,?,?,?,?,?,?)').run(hash([internalVacancyId,url]),internalVacancyId,ident.source,ident.externalVacancyId,ident.canonicalUrl,url,JSON.stringify(payload.sourceEvidence))
  if(descriptionRaw)this.db.prepare('INSERT OR IGNORE INTO vacancy_versions VALUES(?,?,?,?,?)').run(internalVacancyId,descriptionHash,descriptionRaw,observedAt,runId)
  if(payload.enrichmentStatus==='PENDING')this.db.prepare("INSERT INTO enrichment_queue(internalVacancyId) VALUES(?) ON CONFLICT(internalVacancyId) DO UPDATE SET status='PENDING'").run(internalVacancyId)
  else this.db.prepare("UPDATE enrichment_queue SET status='COMPLETE',error=NULL WHERE internalVacancyId=?").run(internalVacancyId)
  if(r.scoreBreakdown)this.db.prepare('INSERT OR IGNORE INTO vacancy_assessments VALUES(?,?,?,?)').run(internalVacancyId,runId,hash(r.scoreBreakdown),JSON.stringify(r))
  if(company && title && !priorObservation)for(const c of this.db.prepare("SELECT internalVacancyId FROM vacancies WHERE internalVacancyId!=? AND (fingerprint=? OR (json_extract(payload,'$.company')=? COLLATE NOCASE AND json_extract(payload,'$.originalTitle')=? COLLATE NOCASE)) AND (identityStatus!='RESOLVED' OR ?!='RESOLVED')").all(internalVacancyId,fingerprint,company,title,identityStatus) as any[])this.db.prepare('INSERT OR IGNORE INTO identity_reviews VALUES(?,?,?,?)').run(internalVacancyId,c.internalVacancyId,'Fingerprint candidate; not merged','NEEDS_REVIEW')
  return internalVacancyId
 }
 lead(runId:string,r:any){
  const key=hash(r.originalPostUrl??r)
  this.db.prepare('INSERT OR IGNORE INTO opportunity_leads VALUES(?,?,?)').run(key,runId,JSON.stringify(r))
  return key
 }
 resolveIdentity(id:string,r:any):boolean {
  const ident=identity(r);if(!ident.externalVacancyId&&!ident.canonicalUrl)return false
  const other:any=this.db.prepare('SELECT internalVacancyId FROM vacancy_sources WHERE (source=? AND externalVacancyId=?) OR canonicalUrl=?').get(ident.source,ident.externalVacancyId,ident.canonicalUrl)
  if(other&&other.internalVacancyId!==id){this.db.prepare('INSERT OR IGNORE INTO identity_reviews VALUES(?,?,?,?)').run(id,other.internalVacancyId,'Resolved source identity conflicts with historical entity','NEEDS_REVIEW');return false}
  const old:any=this.db.prepare('SELECT payload FROM vacancies WHERE internalVacancyId=?').get(id);if(!old)return false
  this.db.prepare('UPDATE vacancies SET identityKey=?,identityStatus=?,payload=? WHERE internalVacancyId=?').run(ident.externalVacancyId?`${ident.source}:${ident.externalVacancyId}`:`url:${ident.canonicalUrl}`,'RESOLVED',JSON.stringify({...JSON.parse(old.payload),...ident}),id)
  this.db.prepare('INSERT OR IGNORE INTO vacancy_sources VALUES(?,?,?,?,?,?,?)').run(hash([id,ident.canonicalUrl]),id,ident.source,ident.externalVacancyId,ident.canonicalUrl,ident.supplied,JSON.stringify(r.sourceEvidence??r))
  return true
 }
 sourceCoverage(runId:string,channel:string,value:any){
  const config=JSON.parse(String(this.db.prepare('SELECT config FROM search_runs WHERE runId=?').get(runId)?.config??'{}'))
  config.coverage??={}
  config.coverage[channel]={...config.coverage[channel],...value}
  this.db.prepare('UPDATE search_runs SET config=? WHERE runId=?').run(JSON.stringify(config),runId)
 }
 finish(runId:string,errors:any[]=[]){this.db.prepare('UPDATE search_runs SET status=?,errors=? WHERE runId=?').run(errors.length?'PARTIAL':'COMPLETED',JSON.stringify(errors),runId)}
 pending(limit=5):any[]{return this.db.prepare("SELECT v.* FROM enrichment_queue q JOIN vacancies v USING(internalVacancyId) WHERE q.status='PENDING' ORDER BY q.attempts,v.lastSeenAt DESC LIMIT ?").all(limit).map((v:any)=>({...JSON.parse(v.payload),identityStatus:v.identityStatus}))}
 detailFailure(runId:string,id:string,error:string){
  this.db.exec('BEGIN IMMEDIATE')
  try{
   this.db.prepare('UPDATE enrichment_queue SET attempts=attempts+1,error=? WHERE internalVacancyId=?').run(error,id)
   for(const table of ['vacancies','vacancy_observations']){
    const statement=this.db.prepare("UPDATE "+table+" SET payload=json_set(payload,'$.detailAttempted',json('true'),'$.detailError',?,'$.missingReasons.descriptionRaw',?) WHERE internalVacancyId=? AND json_extract(payload,'$.descriptionRaw') IS NULL"+(table==='vacancies'?'':' AND runId=?'))
    statement.run(error,error,id,...(table==='vacancies'?[]:[runId]))
   }
   this.db.exec('COMMIT')
  }catch(e){this.db.exec('ROLLBACK');throw e}
 }
 report(runId:string){
  const run:any=this.db.prepare('SELECT * FROM search_runs WHERE runId=?').get(runId)
  if(!run)throw new Error('Unknown run '+runId)
  const records:any[]=this.db.prepare('SELECT v.*,o.discoveryStatus,o.changeStatus,o.observedAt,o.payload AS observationPayload FROM vacancy_observations o JOIN vacancies v USING(internalVacancyId) WHERE o.runId=?').all(runId).map((v:any)=>contract({...JSON.parse(v.observationPayload),identityStatus:v.identityStatus,discoveryStatus:v.discoveryStatus,changeStatus:v.changeStatus,firstSeenAt:v.firstSeenAt,lastSeenAt:v.lastSeenAt,seenCount:v.seenCount}))
  const group=(r:any)=>['CLOSED','ARCHIVED','REMOVED'].includes(r.availabilityStatus)?5:r.relevanceStatus==='REJECTED'||r.relevanceStatus==='LOW_FIT'?4:r.enrichmentStatus==='PENDING'?3:r.relevanceStatus==='POSSIBLE_MATCH'||r.relevanceStatus==='UNKNOWN'?2:r.discoveryStatus==='NEW'?0:1
  records.sort((a,b)=>group(a)-group(b)||(a.discoveryStatus==='NEW'?-1:0)-(b.discoveryStatus==='NEW'?-1:0)||(b.fitScore??-1)-(a.fitScore??-1))
  const count=(p:(r:any)=>boolean)=>records.filter(p).length
  const config=JSON.parse(run.config), timezone=config.timezone??'Europe/Moscow', reportDay=calendarDay(run.startedAt,timezone)
  const metrics={totalDiscovered:records.length,uniqueVacancies:records.length,new:count(r=>r.discoveryStatus==='NEW'),old:count(r=>r.discoveryStatus==='OLD'),unknownNovelty:count(r=>r.discoveryStatus==='UNKNOWN'),detailed:count(r=>r.enrichmentStatus==='COMPLETE'),pending:count(r=>r.enrichmentStatus==='PENDING'),excluded:count(r=>Boolean(r.exclusionReason)&&r.relevanceStatus==='REJECTED'),unenriched:count(r=>r.enrichmentStatus==='PENDING'&&!(r.exclusionReason&&r.relevanceStatus==='REJECTED')),relevant:count(r=>r.relevanceStatus==='MATCH'),irrelevant:count(r=>['REJECTED','LOW_FIT'].includes(r.relevanceStatus)),previouslyApplied:count(r=>['APPLIED','REJECTED','IN_PROCESS'].includes(r.applicationStatus)),publishedToday:count(r=>Boolean(reportDay&&calendarDay(r.datePosted,timezone)===reportDay)),changed:count(r=>r.changeStatus!=='UNCHANGED'),databaseSize:(this.db.prepare('SELECT count(*) AS n FROM vacancies').get() as any).n,sourceErrors:JSON.parse(run.errors).length}
  const dailyList=records.filter(showInDailyList)
  const activeShortlist=dailyList.filter(r=>r.shortlistStatus==='ACTIVE'&&r.relevanceStatus==='MATCH')
  return {sections:sections(records),allChatPages:renderDailyChat(records,10,'Все вакансии'),activeShortlist,runId,status:run.status,startedAt:run.startedAt,timezone,coverage:config.coverage??null,metrics,records,dailyList,dailyChatPages:renderDailyChat(dailyList),leads:this.db.prepare('SELECT payload FROM opportunity_leads WHERE runId=?').all(runId).map((v:any)=>JSON.parse(v.payload)),errors:JSON.parse(run.errors)}
 }
 writeReport(runId:string,root:string){const report=this.report(runId);const esc=(v:any)=>String(v??'UNKNOWN').replace(/\|/g,'\\|').replace(/[\r\n]+/g,' ');
  const publications=report.leads.slice().sort((a,b)=>Number(!!b.hiringSignal)-Number(!!a.hiringSignal)).map(lead=>{
   if(!lead.hiringSignal)return '- '+esc(lead.title??lead.originalTitle??lead.text??JSON.stringify(lead))
   const link=lead.originalPostUrl||lead.authorProfileUrl
   const reference=typeof link==='string'&&/^https:\/\/(?:[\w-]+\.)*linkedin\.com\/[^\s<>()]+$/i.test(link)
     ? ` [${lead.originalPostUrl?'Post':'Author profile'}](${link})` : ''
   return `- **Hiring signal** · ${esc(lead.authorFullName)}${reference} · ${esc(lead.body||lead.text)}`
  })
  const md=[`# Search results — ${runId}`,'',`Status: ${report.status}`,'',JSON.stringify(report.metrics),'','| Discovery | Company | Title | Source | URL | Published | First seen | Last seen | Fit | Availability | Application | Relevance | Enrichment |','|---|---|---|---|---|---|---|---|---|---|---|---|---|',...report.records.map(r=>'| '+[r.discoveryStatus,r.company,r.originalTitle,r.source,r.canonicalUrl?`[Open](${r.canonicalUrl})`:'IDENTITY_UNRESOLVED',r.datePosted??(r.datePostedApproximate?`~${r.datePostedApproximate} (${r.publicationDateRaw})`:r.publicationDateRaw),r.firstSeenAt,r.lastSeenAt,r.fitScore??'NOT_SCORED',r.availabilityStatus,r.applicationStatus,r.relevanceStatus,r.enrichmentStatus].map(esc).join(' | ')+' |'),'','## Publications and unverified leads','',...publications,'',...report.allChatPages,...Object.entries(report.sections).map(([name,ids])=>'## '+name+' ('+ids.length+')\n'+ids.map(id=>report.records.findIndex(r=>r.vacancyId===id)+1).join(', '))].join('\n');mkdirSync(resolve(root,'job_scraper/runs'),{recursive:true});writeFileSync(resolve(root,'job_scraper/runs',runId+'-it.md'),report.dailyChatPages.join('\n\n---\n\n')+'\n');for(const name of ['unified-search-results',`job_scraper/runs/${runId}`]){writeFileSync(resolve(root,name+'.json'),JSON.stringify(report,null,2));writeFileSync(resolve(root,name+'.md'),md);writeFileSync(resolve(root,name+'.html'),registryHtml(report.records))}return report}
 writeViewer(root:string){
  const rows=this.db.prepare('SELECT * FROM vacancies ORDER BY lastSeenAt DESC').all().map(v=>contract({...JSON.parse(String(v.payload)),firstSeenAt:v.firstSeenAt,lastSeenAt:v.lastSeenAt}))
  writeFileSync(resolve(root,'job_scraper/vacancies.html'),registryHtml(rows))
 }
 close(){this.db.close()}
}
