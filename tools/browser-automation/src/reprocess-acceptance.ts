// Offline re-normalization of identified MCP observations. Browser evidence is immutable.
import {readFileSync} from 'node:fs'
import {PersistentSearch} from './persistent-search.ts'
import {summarize} from './vacancy-contract.ts'
import {cleanDescription} from './job-detail.ts'
for(const id of process.argv.slice(2)){
 if(!/^scrape-\d+-[a-z0-9]+$/.test(id))throw Error('Invalid ID')
 const root='job_scraper/runs/'+id
 const events=JSON.parse(readFileSync(root+'/browser.json','utf8'))
 const s=new PersistentSearch(root,id)
 try{
  for(const event of events)for(const a of event.attempts){
   if(!a.savedId||!a.result)continue
   const original=s.store.db.prepare('SELECT * FROM vacancies WHERE internalVacancyId=?').get(a.savedId)!
   const r=JSON.parse(String(original.payload))
   const descriptionRaw=cleanDescription(a.result.descriptionRaw)
   s.save({...r,descriptionRaw,descriptionText:descriptionRaw,descriptionSummary:summarize(descriptionRaw,r.responsibilities)},'acceptance',String(original.lastSeenAt))
  }
  s.store.writeReport(id,root)
  s.store.writeViewer(root)
 }finally{s.close()}
}
