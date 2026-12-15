import { readFileSync, readdirSync, mkdirSync, copyFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve, relative, dirname } from 'node:path'
import { VacancyStore, identity, hash, normalize } from './vacancy-store.ts'

export function decodeEvidence(value:any):any { if(!value)return null;const text=value.content?.find((c:any)=>c.type==='text')?.text;if(!text)return value;const body=text.match(/```(?:json)?\s*([\s\S]*?)\s*```/)?.[1];try{return JSON.parse(body??text)}catch{return text} }
export function acceptanceCards(data:any):any[]{
 const evidence=data.evidence??{}, jobs=decodeEvidence(evidence.jobsEvidence), cards=decodeEvidence(evidence.jobCards)??[], snapshot=decodeEvidence(evidence.jobsSnapshot)??''
 const blocks=(jobs?.text??'').split(/\n\n+/).map((s:string)=>s.trim())
 const labels=[...String(snapshot).matchAll(/button "([^\n]*? Dismiss ([^\n]*?) job[^\n]*?)"/g)].filter(m=>!m[1].startsWith('Dismiss '))
 const output:any[]=[];let cursor=0
 for(const [index,m] of labels.entries()){
  const title=m[2];let at=blocks.findIndex((b:string,i:number)=>i>=cursor&&(normalize(b)===normalize(title)||b.split('\n').some(l=>normalize(l)===normalize(title))));cursor=at>=0?at+3:cursor
  const company=at>=0?blocks[at+1]:null, location=at>=0?blocks[at+2]:null
  const publicationDateRaw=m[1].match(/Posted (\d+\s+(?:hour|day|week)s? ago)/i)?.[1]??null
  const saved=/\bjob Saved(?:\s|$)/i.test(m[1])
  const identified=cards.find((c:any)=>c.text?.includes(title)&&company&&c.text.includes(company))
  output.push({source:'linkedin',externalVacancyId:identified?.id??null,title,company,location,publicationDateRaw,...(saved?{applicationStatus:'SAVED',applicationStatusEvidence:m[1]}:{}),evidenceKey:`acceptance-linkedin-card-${index}`,sourceEvidence:{snapshotLabel:m[1],cardIndex:index,searchUrl:jobs?.url},enrichmentStatus:'PENDING',relevanceStatus:'POSSIBLE_MATCH'})
 }
 const hh=decodeEvidence(evidence.hhCards)?.cards??[]
 for(const card of hh){const text=card.ancestors?.[0]??card.text??'';const lines=text.split('\n');const company=lines.find((l:string)=>/^ООО|CLICKLEAD/.test(l))??null;output.push({source:'hh',title:card.title,url:card.url,company,sourceEvidence:card,rawCardText:text,enrichmentStatus:'PENDING',relevanceStatus:'UNKNOWN'})}
 for(const r of data.results??[]){const id=identity(r);const target=output.find(o=>{const oi=identity(o);return id.externalVacancyId&&oi.externalVacancyId===id.externalVacancyId&&oi.source===id.source});if(target)Object.assign(target,r,target.applicationStatus==='SAVED'&&(!r.applicationStatus||r.applicationStatus==='UNKNOWN')?{applicationStatus:'SAVED',applicationStatusEvidence:target.applicationStatusEvidence}:{},{enrichmentStatus:'COMPLETE',relevanceStatus:r.fit==='low'?'LOW_FIT':r.relevance??'POSSIBLE_MATCH'});else output.push(r)}
 for(const r of data.excludedCards??[]){const id=identity(r);const target=output.find(o=>identity(o).canonicalUrl===id.canonicalUrl);if(target)Object.assign(target,{exclusionReason:r.reason,relevanceStatus:"REJECTED"});else output.push({...r,enrichmentStatus:'PENDING',relevanceStatus:'REJECTED'})}
 return output
}

export function historicalRows(data:any):{records:any[];leads:any[]} {
 const records:any[]=[],leads:any[]=[];const visited=new Set<object>()
 function walk(v:any,context:any={},path='root'){
  if(!v||typeof v!=='object'||visited.has(v))return;visited.add(v)
  if(Array.isArray(v)){v.forEach((r,i)=>walk(r,context,path+'.'+i));return}
  const timestamp=v.discoveredAt??v.observedAt??v.runDate??v.reportDate??v.checkedAt??context.timestamp??null
  const title=v.originalTitle??v.title??v.role
  const url=v.canonicalUrl??v.canonicalJobUrl??v.jobUrl??v.vacancyUrl??v.url
  const looksLike=title&&(url||v.externalVacancyId||v.company||v.employer||v.sourceCompany||v.authorFullName)
  if(v.opportunityKey||v.opportunityClassification||v.sourcePostIds){leads.push({...v,evidenceKey:path});return}
  if(looksLike||v.author||v.postUrl){const row={...v,observedAt:v.first_seen??v.firstSeenAt??timestamp,evidenceKey:path,source:v.source??v.sourcePortal??v.channel??context.source};if(/FEED|POST/i.test(v.channel??v.discoveryChannel??'')||v.originalPostUrl||v.authorFullName||v.author||v.postUrl)leads.push(row);else records.push(row);return}
  for(const [k,x]of Object.entries(v))if(!['evidence','provenance','sourceEvidence','candidateEvidence','scoreBreakdown','skillMatching'].includes(k))walk(x,{timestamp,source:v.source??context.source},path+'.'+k)
 }
 walk(data);for(const r of records){const assessment=data.fitScoreAssessment;if(assessment&&String(assessment.vacancyId)===identity(r).externalVacancyId){Object.assign(r,{fitScore:assessment.fitScore,fitScoreStatus:assessment.status,scoreBreakdown:assessment.scoreBreakdown,gaps:assessment.gaps,mandatoryRequirementConflicts:assessment.mandatoryRequirementConflicts})}};return {records,leads}
}

export function auditFiles(root:string):string[]{
 const paths:string[]=[]
 function scan(dir:string){if(!existsSync(dir))return;for(const e of readdirSync(dir,{withFileTypes:true})){if(e.isDirectory()){if(['node_modules','.git','.browser-data','fixtures','backups','runs','.codex','cv','cover_letters','documents','templates'].includes(e.name))continue;scan(resolve(dir,e.name))}else if(/\.(json|sqlite|db|csv|md)$/i.test(e.name))paths.push(resolve(dir,e.name))}}
 scan(root);return paths
}

export function migrateHistory(root:string,dbPath=resolve(root,'job_scraper/vacancies.sqlite')){
 const files=auditFiles(root), backup=resolve(root,'job_scraper/backups/phase-3.4-'+new Date().toISOString().replace(/[:.]/g,'-'));mkdirSync(backup,{recursive:true})
 const candidates=files.filter(f=>{const p=relative(root,f).replaceAll('\\','/');return /\.json$/.test(f)&&!/(node_modules|package|tsconfig|settings|schema|fixture|test-results|phase-3.4|mcp-2026-12-14|\/runs\/)/i.test(p)&&(/^(job_scraper\/seen_jobs|[^/]+\.json$|\.phase-.*backup\/|tools\/browser-automation\/test-artifacts\/)/.test(p))})
 const preserve=new Set([...candidates,...files.filter(f=>/seen_jobs|job_search_tracker|mcp-2026-12-14|\.sqlite$|\.db$|unified-search-results\.md$/.test(f))])
 for(const f of preserve){const to=resolve(backup,relative(root,f));mkdirSync(dirname(to),{recursive:true});copyFileSync(f,to)}
 const inventory=files.map(f=>({path:relative(root,f),type:f.split('.').pop()}));writeFileSync(resolve(backup,'inventory.json'),JSON.stringify(inventory,null,2))
 const store=new VacancyStore(dbPath), imports:any[]=[]
 const applicationEvidence=resolve(root,'job_scraper/mcp-2026-12-14-hh-history.json');
 if(existsSync(applicationEvidence)){const ev=decodeEvidence(JSON.parse(readFileSync(applicationEvidence,'utf8')));const lines=(ev?.text??'').split('\n');const statuses=/^(?:Не\s+просмотрен|Просмотрен|Отказ:.*|Приглашение на собеседование)$/iu;const run='import-hh-application-history-2026-12-14';store.begin(run,{file:'job_scraper/mcp-2026-12-14-hh-history.json'},null,'IMPORT');let count=0;for(let i=0;i<lines.length-3;i++){if(!statuses.test(lines[i])||!/^\d{1,2}\s+\p{L}+/u.test(lines[i+3]))continue;store.save(run,{source:'hh',title:lines[i+1],company:lines[i+2],applicationStatus:lines[i].startsWith('Отказ')?'REJECTED':'APPLIED',sourceEvidence:lines.slice(i,i+4),evidenceKey:hash(lines.slice(i,i+4)),historicalUncertain:true},null);count++}store.finish(run);imports.push({file:applicationEvidence,records:count})}
 const currentPath=resolve(root,'job_scraper/mcp-2026-12-14-results.json');const currentIds=new Set(existsSync(currentPath)?acceptanceCards(JSON.parse(readFileSync(currentPath,'utf8'))).map(r=>identity(r).canonicalUrl).filter(Boolean):[])
 for(const f of candidates){try{const data=JSON.parse(readFileSync(f,'utf8'));const {records,leads}=historicalRows(data);if(data.metrics&&Array.isArray(data.records))continue;if(!records.length&&!leads.length)continue;const file=relative(root,f).replaceAll('\\','/');const runId=data.runId?'historical-'+data.runId:'import-'+hash(file).slice(0,20);store.begin(runId,{file},data.discoveredAt??data.startedAt??data.runDate??null,data.runId?'HISTORICAL':'IMPORT');let excludedCurrent=0;for(const r of records){if(file==='job_scraper/seen_jobs.json'&&r.first_seen==='2026-12-14'&&currentIds.has(identity(r).canonicalUrl)){excludedCurrent++;continue}store.save(runId,{...r,evidenceKey:file+':'+r.evidenceKey,historicalUncertain:true},r.observedAt??null)}for(const r of leads)store.lead(runId,r);store.finish(runId);imports.push({file,records:records.length-excludedCurrent,excludedCurrent,leads:leads.length})}catch(e){imports.push({file:relative(root,f),error:String(e)})}}
 const summary={backup,imports,statistics:Object.fromEntries(['vacancies','vacancy_observations','vacancy_versions','opportunity_leads','search_runs','identity_reviews'].map(t=>[t,(store.db.prepare(`SELECT count(*) AS n FROM ${t}`).get() as any).n]))}
 writeFileSync(resolve(root,'job_scraper/phase-3.4-migration.json'),JSON.stringify(summary,null,2));store.close();return summary
}

// Recovered Feed cards are observations, never verified vacancies.
export function snapshotFeedLeads(evidence:any):any[]{
 const feed=decodeEvidence(evidence), posts=String(feed?.text??'').split('Feed post').slice(1)
 return posts.flatMap(post=>{
  const lines=post.split(/\n/).map(s=>s.trim()).filter(Boolean)
  if(!lines.length||lines[0]==='Recommended for you')return []
  const badge=lines.findIndex(s=>/^•\s*(?:1st|2nd|3rd)/i.test(s))
  const author=badge>0?lines[badge-1]:null
  return [{text:post.trim(),source:'linkedin',channel:'LINKEDIN_FEED',sourceUrl:feed?.url,authorFullName:author,sourceIdentificationStatus:author?'IDENTIFIED_AUTHOR_ONLY':'UNVERIFIED',verificationStatus:'UNVERIFIED'}]
 })
}
