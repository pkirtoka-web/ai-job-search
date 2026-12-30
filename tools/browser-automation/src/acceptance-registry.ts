import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {generateDailyExecutiveReport} from './daily-executive-report.ts'
import {verifyExtraction} from './verify-extraction.ts'
const ids=process.argv.slice(2)
const verification=verifyExtraction(ids)
if(verification.issues.length)throw Error(verification.issues.join(', '))
const root=resolve('job_scraper/runs/corporate-acceptance')
mkdirSync(root,{recursive:true})
const runs=ids.map(id=>JSON.parse(readFileSync('job_scraper/runs/'+id+'/unified-search-results.json','utf8')))
const records=runs.flatMap(run=>run.records.map((r:any)=>({...r,runId:run.runId})))
if(records.length!==verification.totals.savedToDatabase||records.length!==new Set(records.map(r=>r.vacancyId)).size)throw Error('Invalid acceptance totals')
const report={runId:'corporate-acceptance',mode:'ACCEPTANCE',status:verification.status,startedAt:runs[0].startedAt,runIds:ids,metrics:verification.totals,records}
writeFileSync(resolve(root,'unified-search-results.json'),JSON.stringify(report))
const result=await generateDailyExecutiveReport(root)
const read=(ext:string)=>readFileSync(resolve(root,'daily-executive-report.'+ext),'utf8')
const html=read('html'),md=read('md'),json=JSON.parse(read('json'))
if((md.match(/^\d+\. /gm)||[]).length!==records.length||json.records.length!==records.length||result.allChatPages.length!==Math.ceil(records.length/10))throw Error('Page count')
const esc=(v:string)=>v.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
for(const [i,r] of records.entries()){
 const row=json.records[i],line=json.allChatPages[Math.floor(i/10)]
 const url=r.canonicalUrl?.replaceAll('(','%28').replaceAll(')','%29')
 if(!html.includes('data-id="'+r.vacancyId+'"')||!md.includes(line)||r.descriptionRaw&&(r.descriptionRaw!==row.descriptionRaw||!html.includes(esc(r.descriptionRaw)))||url&&(!line.includes(url)||!html.includes(esc(r.canonicalUrl))))throw Error('Report loss '+r.vacancyId)
}
console.log({rows:records.length,pages:result.allChatPages.length,root})
