import {VacancyStore} from './vacancy-store.ts'
import { resolve } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import { migrateHistory, acceptanceCards, decodeEvidence } from './vacancy-import.ts'
import { PersistentSearch } from './persistent-search.ts'
import { feedPlan, finishFeed, saveFeedBatch } from './linkedin-feed.ts'
import { linkedInFeedScript } from './linkedin-feed-dom.ts'

const args=process.argv.slice(2), root=resolve(args.includes('--root')?args[args.indexOf('--root')+1]:'.')
if(args[0]==='viewer'){const store=new VacancyStore(resolve(root,'job_scraper/vacancies.sqlite'));try{store.writeViewer(root)}finally{store.close()}}
else if(args[0]==='feed-script')console.log(linkedInFeedScript(args.includes('--scroll')))
else if(args[0]==='feed-plan')console.log(JSON.stringify(feedPlan(root)))
else if(args[0]==='checkpoint'){
 if(!args.includes('--run-id')||!args.includes('--input'))throw new Error('Both --input and --run-id required')
 const runId=args[args.indexOf('--run-id')+1]
 if(!/^[a-zA-Z0-9_-]+$/.test(runId))throw new Error('Invalid run ID')
 const page=JSON.parse(readFileSync(resolve(root,args[args.indexOf('--input')+1]),'utf8'))
 const session=await new PersistentSearch(root,runId,page.config??{},page.observedAt??new Date().toISOString()).init()
 try{
  for(const r of page.records??[])session.save(r,page.query,page.observedAt)
  for(const lead of page.leads??[])session.store.lead(runId,lead)
  if(page.feed){
   const plan=feedPlan(root,page.config?.maxFeedScrolls)
   const coverage=saveFeedBatch(session,plan,page.feed)
   console.log(JSON.stringify({channel:'LINKEDIN_FEED',...coverage}))
  }
  if(args.includes('--finish')){
   const errors=[...(page.errors??[])]
   const failure=finishFeed(session)
   if(failure&&!errors.some(e=>e.channel==='LINKEDIN_FEED'))errors.push(failure)
   console.log(JSON.stringify(session.finish(errors).metrics))
  }
 }finally{session.close()}
}
else if(args[0]==='migrate')console.log(JSON.stringify(migrateHistory(root),null,2))
else if(args[0]==='import'){
 const input=args[args.indexOf('--input')+1];if(!input)throw new Error('--input required')
 const data=JSON.parse(readFileSync(resolve(root,input),'utf8'))
 const runId=args.includes('--run-id')?args[args.indexOf('--run-id')+1]:'mcp-2026-12-14'
 const session=await new PersistentSearch(root,runId,{importFile:input,coverage:'Only observed cards; result-count badge is not coverage'},'2026-12-14').init()
 try{const rows=acceptanceCards(data);for(const r of rows)session.save(r,'recovered observed card','2026-12-14');const feed=decodeEvidence(data.evidence?.feedEvidence);for(const text of (feed?.text??'').split('Feed post').slice(1)){if(text.trim().startsWith('Recommended for you'))continue;session.store.lead(runId,{text:text.trim(),source:'linkedin',channel:'LINKEDIN_FEED',sourceUrl:feed.url,verificationStatus:'UNVERIFIED',discoveryStatus:'UNKNOWN'})}const report=session.finish();writeFileSync(resolve(root,'job_scraper/phase-3.4-current-import.json'),JSON.stringify({input,runId,inputCards:rows.length,metrics:report.metrics},null,2));console.log(JSON.stringify({runId,inputCards:rows.length,metrics:report.metrics},null,2))}finally{session.close()}
}else throw new Error('Usage: vacancy-cli.ts feed-plan|feed-script|checkpoint|migrate|import [--root <workspace>] [--input file --run-id id] [--scroll]')
