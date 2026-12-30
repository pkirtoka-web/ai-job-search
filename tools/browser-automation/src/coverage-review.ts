import {resolve} from 'node:path'
import {readFileSync,writeFileSync,existsSync,copyFileSync,renameSync} from 'node:fs'

// This stage only downgrades claims. Preserve every original observation.
export function insufficientProof(row:any):string|null{
 if(!row.executionStatus.startsWith('SEARCHED_'))return null
 if(!row.actualUrlOpened||!row.finalUrl||!row.pagesVisited||!row.searchEvidence.length)return 'Missing navigation or result evidence'
 if(row.skippedQueries.length||!row.plannedQueries.every((q:string)=>row.executedQueries.includes(q)))return 'Unconfirmed queries'
 const pages=row.searchEvidence.filter((e:any)=>e.action!=='local')
 if(pages.some((e:any)=>e.examples?.some((url:string)=>/guidelines|talent-community|join-our-team|hiring-process|privacy-policy|how-to-apply|cookie-policy|\/jobs\/(?:team|city|location|category)[_/]/i.test(url))))return 'Non-vacancy navigation among card examples'
 if(row.searchMethod==='LOCAL_CATALOG'){
  if(row.executionStatus==='SEARCHED_WITH_RESULTS'&&!row.searchEvidence.some((e:any)=>e.action==='local'&&e.matchExamples?.length))return 'No independently confirmed local matching title'
  const local=row.searchEvidence.filter((e:any)=>e.action==='local')
  if(!local.length||!local.every((e:any)=>pages.some((p:any)=>p.total>0&&p.total===e.catalogSize||!e.catalogSize&&p.empty)))return 'Catalog total not independently confirmed'
  if(row.executionStatus==='SEARCHED_NO_MATCH'&&local.some((e:any)=>e.count))return 'Local matches detected'
 }
 if(row.executionStatus==='SEARCHED_NO_MATCH'&&row.searchMethod!=='LOCAL_CATALOG'){
  if(!row.plannedQueries.length||!row.plannedQueries.every((q:string)=>pages.some((e:any)=>e.query===q&&e.empty&&e.count===0)))return 'Missing explicit empty state per term'
 }
 if(row.sourceId==='LINKEDIN_JOBS'&&pages.some((e:any)=>e.count>=24))return 'Search page cap reached, further results possible'
 if(row.sourceId==='HH'&&pages.at(-1)?.count>0)return 'Search page cap reached without end evidence'
 return null
}
export function sourceErrors(rows:any[]){
 return rows.filter(r=>!['ALIAS','REFERENCE_ONLY','URL_UNVERIFIED'].includes(r.executionStatus)&&!r.executionStatus.startsWith('SEARCHED_'))
  .map(r=>({sourceId:r.sourceId,status:r.executionStatus,error:r.errorReason}))
}
export function reviewCoverage(dir:string){
 const path=resolve(dir,'source-execution-results.json')
 const original=resolve(dir,'source-execution-before-review.json')
 const result=JSON.parse(readFileSync(path,'utf8'))
 const changed=[]
 for(const row of result.executions){
  if(row.executionStatus==='SOURCE_UNAVAILABLE'&&/ERR_TIMED_OUT/i.test(row.errorReason)){
   changed.push({sourceId:row.sourceId,from:row.executionStatus,reason:'ERR_TIMED_OUT'})
   row.executionStatus='TIMEOUT'
  }
  const reason=insufficientProof(row)
  if(reason){
   changed.push({sourceId:row.sourceId,from:row.executionStatus,reason})
   row.executionStatus='PARTIAL_SEARCH'
   row.errorReason=reason
  }
 }
 if(changed.length){
  if(!existsSync(original))copyFileSync(path,original)
  writeFileSync(path+'.tmp',JSON.stringify(result,null,2))
  renameSync(path+'.tmp',path)
 }
 return changed
}
if(process.argv[1]?.endsWith('coverage-review.ts')){
 const id=process.argv[2]
 if(!/^scrape-\d+-[a-f\d]{8}$/.test(id))throw Error('Invalid run')
 console.log(reviewCoverage(resolve(import.meta.dirname,'../../../job_scraper/runs',id)))
}
