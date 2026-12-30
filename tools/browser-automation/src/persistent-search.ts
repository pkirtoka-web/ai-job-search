import { classifyAvailability } from './availability.ts'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { VacancyStore } from './vacancy-store.ts'
import { matchSkills, score } from './daily-executive-report.ts'
import { loadLocalApplicationHistory, reconcileApplication } from './history.ts'
import { classifyRole } from './extraction.ts'
import { approximatePublication } from './report-dates.ts'
import { vacancyFacts } from './vacancy-facts.ts'
import { isStageOperations } from './recommendations.ts'
import { readFile } from 'node:fs/promises'

export function assessCollected(r:any) {
 r=vacancyFacts(r)
 const description=r.descriptionRaw??r.descriptionText??r.description??''
 if(isStageOperations(r))return {...r,relevanceStatus:'REJECTED',fitScore:null,fitScoreStatus:'NOT_SCORED',enrichmentStatus:description?'COMPLETE':'PENDING',exclusionReason:'Руководство сценическим оборудованием и постановочной техникой'}
 const relevance=r.relevanceStatus??r.relevance??classifyRole(r.originalTitle??r.title??'')
 if(!description||relevance==='REJECTED')return {...r,relevanceStatus:relevance,fitScore:null,fitScoreStatus:'NOT_SCORED',enrichmentStatus:description?'COMPLETE':'PENDING',exclusionReason:r.exclusionReason??(relevance==='REJECTED'?'Role outside target vocabulary':null)}
 const skillMatching=matchSkills({...r,descriptionRaw:description}), assessment=score({...r,descriptionRaw:description},skillMatching)
 return {...r,...assessment,relevanceStatus:relevance,skillMatching,enrichmentStatus:'COMPLETE',requirements:r.requirements,matches:skillMatching.filter(s=>s.matchStatus==='STRONG_MATCH'),gaps:skillMatching.filter(s=>s.matchStatus==='PARTIAL_MATCH'),mandatoryRequirementConflicts:r.mandatoryRequirementConflicts??[],assessmentLimitations:['Automated preliminary evaluation using existing scoring function and weights; behavioral score is an unverified prior, not independent culture research.','Reporting line, relocation and mandatory requirements need evidence review.']}
}

export class PersistentSearch {
 store:VacancyStore;runId:string;root:string;history:any;timezone:string
 constructor(root:string,runId='scrape-'+Date.now()+'-'+randomUUID().slice(0,8),config:any={},startedAt:string|null=new Date().toISOString()) {this.root=root;this.runId=runId;this.timezone=config.timezone??process.env.SCRAPE_REPORT_TIMEZONE??'Europe/Moscow';this.store=new VacancyStore(resolve(root,'job_scraper/vacancies.sqlite'));this.store.begin(runId,config,startedAt)}
 async init(){this.history=await loadLocalApplicationHistory(resolve(this.root,'job_search_tracker.csv'));try{const platform=JSON.parse(await readFile(resolve(this.root,'application-history-reconciliation.json'),'utf8'));for(const r of platform.linkedin?.accessibleRecords??[])this.history.records.push({...r,applicationStatusEvidence:'Read-only projection: application-history-reconciliation.json; '+(r.evidence??'')})}catch{}return this}
 save(r:any,query='',at:string|null=new Date().toISOString()){
  const base:any={...r,title:r.title??r.originalTitle??'',company:typeof r.company==='string'?{name:r.company}:r.company??{name:r.employer||r.sourceCompany||''},locations:r.locations??[r.location].filter(Boolean)}
  if(r.descriptionRaw||r.descriptionText||r.rawCardText){
   const a=classifyAvailability(r.descriptionRaw||r.descriptionText||r.rawCardText,r.source)
   if(a.status!=='UNKNOWN')Object.assign(base,{availabilityStatus:a.status,archivedAt:a.archivedAt,availabilityEvidence:a.evidence,availabilityCheckedAt:at})
  }
  const reconciled=this.history?reconcileApplication(base,this.history):base
  // Preserve browser evidence of applications when the local tracker has no matching row.
  if(['UNKNOWN','APPLICATION_HISTORY_UNAVAILABLE',undefined].includes(reconciled.applicationStatus)&&r.applicationStatus&&r.applicationStatus!=='UNKNOWN')Object.assign(reconciled,{applicationStatus:r.applicationStatus,applicationStatusEvidence:r.applicationStatusEvidence})
  const assessed=assessCollected(reconciled)
  assessed.applicationHistoryStatus=this.history?.status??'APPLICATION_HISTORY_UNAVAILABLE'
  if(assessed.applicationStatus==='APPLICATION_HISTORY_UNAVAILABLE'||!assessed.applicationStatus)assessed.applicationStatus='UNKNOWN'
  if(assessed.datePosted){assessed.datePostedApproximate=null;assessed.datePostedPrecision='EXACT'}
  else if(assessed.publicationDateRaw){assessed.datePostedApproximate=approximatePublication(assessed.publicationDateRaw,at,this.timezone);assessed.datePostedPrecision=assessed.datePostedApproximate?'APPROXIMATE':'UNKNOWN'}
  if(reconciled.descriptionText && assessed.fitScore!=null){
   const saved=this.store.db.prepare("SELECT payload FROM vacancy_assessments WHERE json_extract(payload,'$.canonicalUrl') IN (?,?) AND json_type(payload,'$.gaps')='array' AND json_type(payload,'$.mandatoryRequirementConflicts')='array' ORDER BY rowid DESC LIMIT 1").get(base.canonicalUrl??'',(base.canonicalUrl??'').replace(/\/$/,'')+'/')
   if(saved){const historical=JSON.parse(String(saved.payload));assessed.previousAssessment={score:historical.fitScore,gaps:historical.gaps,mandatoryRequirementConflicts:historical.mandatoryRequirementConflicts}}
  }
  const id=this.store.save(this.runId,assessed,at,query)
  this.onSaved?.(id,r,query)
  return id
 }
 onSaved?:(id:string,r:any,q:string)=>void
 finish(errors:any[]=[]){this.store.finish(this.runId,errors);return this.store.writeReport(this.runId,this.root)}
 close(){this.store.close()}
}
