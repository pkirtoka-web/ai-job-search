import { DatabaseSync,backup } from 'node:sqlite'
import {writeFileSync,existsSync} from 'node:fs'
const file='job_scraper/vacancies.sqlite',db=new DatabaseSync(file,{readOnly:true})
const path=file+'.p0-'+Date.now()+'.sqlite'
if(process.argv.includes('--backup')){
 if(existsSync(path))throw Error('Backup exists')
 await backup(db,path)
 const copy=new DatabaseSync(path,{readOnly:true})
 if(copy.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok')throw Error('Invalid backup')
 copy.close()
}
const rows=db.prepare('SELECT internalVacancyId,firstSeenAt,payload FROM vacancies').all()
const counts:Record<string,number>={}
const records=rows.flatMap(row=>{
 const r=JSON.parse(String(row.payload))
 counts[r.source]=(counts[r.source]||0)+1
 if(/^(hh|linkedin)/i.test(r.source))return []
 const missing=['descriptionRaw','canonicalUrl','sourceName','fitScore'].filter(k=>r[k]==null||r[k]==='')
 return [{id:row.internalVacancyId,firstSeenAt:row.firstSeenAt,sourceId:r.sourceId,domain:r.canonicalUrl?.split('/')[2],missing}]
})
const summary={backup:existsSync(path)?path:null,total:rows.length,counts,corporate:records.length,affected:records.filter(r=>r.missing.length).length,missing:Object.fromEntries(['descriptionRaw','canonicalUrl','sourceName','fitScore'].map(k=>[k,records.filter(r=>r.missing.includes(k)).length]))}
console.log(summary,records.slice(0,2))
writeFileSync('corporate-source-results.json',JSON.stringify({summary,records},null,2))
db.close()
