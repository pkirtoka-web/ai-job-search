import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { VacancyStore } from './vacancy-store.ts'
import { matchSkills, score } from './daily-executive-report.ts'
import { loadLocalApplicationHistory, reconcileApplication } from './history.ts'
import { classifyRole } from './extraction.ts'
import { isStageOperations } from './recommendations.ts'
import { readFile } from 'node:fs/promises'

export function assessCollected(r:any) {
 const description=r.descriptionRaw??r.descriptionText??r.description??''
 if(isStageOperations(r))return {...r,relevanceStatus:'REJECTED',fitScore:null,fitScoreStatus:'NOT_SCORED',enrichmentStatus:description?'COMPLETE':'PENDING',exclusionReason:'Руководство сценическим оборудованием и постановочной техникой'}
 const relevance=r.relevanceStatus??r.relevance??classifyRole(r.originalTitle??r.title??'')
 if(!description||['REJECTED','LOW_FIT'].includes(relevance))return {...r,relevanceStatus:relevance,fitScore:null,fitScoreStatus:'NOT_SCORED',enrichmentStatus:description?'COMPLETE':'PENDING',exclusionReason:r.exclusionReason??(relevance==='REJECTED'?'Role outside target vocabulary':null)}
 const skillMatching=matchSkills({...r,descriptionRaw:description}), assessment=score({...r,descriptionRaw:description},skillMatching)
 return {...r,...assessment,relevanceStatus:relevance,skillMatching,enrichmentStatus:'COMPLETE',requirements:description.split(/\n+/).filter((s:string)=>/requir|experience|must|proven|strong|опыт|треб|навык|умени|edellyt|osaami/i.test(s)),matches:skillMatching.filter(s=>s.matchStatus==='STRONG_MATCH'),gaps:skillMatching.filter(s=>s.matchStatus==='PARTIAL_MATCH'),mandatoryRequirementConflicts:r.mandatoryRequirementConflicts??[],assessmentLimitations:['Automated preliminary evaluation using existing scoring function and weights; behavioral score is an unverified prior, not independent culture research.','Reporting line, relocation and mandatory requirements need evidence review.']}
}

export class PersistentSearch {
 store:VacancyStore;runId:string;root:string;history:any
 constructor(root:string,runId='scrape-'+Date.now()+'-'+randomUUID().slice(0,8),config:any={},startedAt:string|null=new Date().toISOString()) {this.root=root;this.runId=runId;this.store=new VacancyStore(resolve(root,'job_scraper/vacancies.sqlite'));this.store.begin(runId,config,startedAt)}
 async init(){this.history=await loadLocalApplicationHistory(resolve(this.root,'job_search_tracker.csv'));try{const platform=JSON.parse(await readFile(resolve(this.root,'application-history-reconciliation.json'),'utf8'));for(const r of platform.linkedin?.accessibleRecords??[])this.history.records.push({...r,applicationStatusEvidence:'Read-only projection: application-history-reconciliation.json; '+(r.evidence??'')})}catch{}return this}
 save(r:any,query='',at:string|null=new Date().toISOString()){
  const base={...r,title:r.title??r.originalTitle??'',company:typeof r.company==='string'?{name:r.company}:r.company??{name:''},locations:r.locations??[r.location].filter(Boolean)}
  const reconciled=this.history?reconcileApplication(base,this.history):base
  // Preserve browser evidence of applications when the local tracker has no matching row.
  if(reconciled.applicationStatus==='UNKNOWN'&&r.applicationStatus)reconciled.applicationStatus=r.applicationStatus
  const assessed=assessCollected(reconciled)
  if(reconciled.descriptionText && assessed.fitScore!=null){
   const saved=this.store.db.prepare("SELECT payload FROM vacancy_assessments WHERE json_extract(payload,'$.canonicalUrl') IN (?,?) AND json_type(payload,'$.gaps')='array' AND json_type(payload,'$.mandatoryRequirementConflicts')='array' ORDER BY rowid DESC LIMIT 1").get(base.canonicalUrl??'',(base.canonicalUrl??'').replace(/\/$/,'')+'/')
   if(saved){const historical=JSON.parse(String(saved.payload));assessed.previousAssessment={score:historical.fitScore,gaps:historical.gaps,mandatoryRequirementConflicts:historical.mandatoryRequirementConflicts}}
  }
  return this.store.save(this.runId,assessed,at,query)
 }
 finish(errors:any[]=[]){this.store.finish(this.runId,errors);return this.store.writeReport(this.runId,this.root)}
 close(){this.store.close()}
}
