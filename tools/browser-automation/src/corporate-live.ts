import {planScrape} from './command-router.ts'
import {BrowserTabManager} from './browser-tab-manager.ts'
import {connectedClient} from './connected.ts'
import {portalDom} from './portal-dom.ts'
import {decodeEvidence} from './decode-evidence.ts'
import {extract,direct} from './job-detail.ts'
import {PersistentSearch} from './persistent-search.ts'
import {mkdirSync,writeFileSync,appendFileSync} from 'node:fs'
if(process.env.SCRAPE_CONNECTED!=='1')throw Error('MCP_UNAVAILABLE')
const plan=await planScrape(['scrape'])
const root='job_scraper/runs/'+plan.runId
mkdirSync(root,{recursive:true})
const save=(name:string,value:any)=>writeFileSync(root+'/'+name+'.json',JSON.stringify(value,null,2))
save('plan',plan)
const client=connectedClient(),tabs=new BrowserTabManager(client,plan.runId,e=>appendFileSync(root+'/tabs.jsonl',JSON.stringify(e)+'\n'))
const session=new PersistentSearch(root,plan.runId,{mode:'ACCEPTANCE'})
const rows:any[]=[]
const domains=process.argv.length>2?process.argv.slice(2):['yandex.ru','job.mts.ru','team.vk.company','career.sber.ru','tbank.ru']
try{
 await tabs.start()
 for(const domain of domains){
  tabs.check()
  const source=plan.registry.find(r=>r.canonicalDomain===domain)!
  const row:any={domain,sourceId:source.sourceId,attempts:[],pages:[]}
  rows.push(row)
  tabs.sourceId=source.sourceId
  try{
   const entry=process.env.ACCEPTANCE_LISTING
   const url=entry&&new URL(entry).hostname===new URL(source.suppliedUrl!).hostname?entry:source.suppliedUrl!
   const id=await tabs.listing(url)
   const visited=new Set<string>()
   for(let n=0;n<4;n++){
    const data=decodeEvidence(await client.evaluateScript(id,'async () => ('+portalDom.toString()+')("read","","")'))
    row.pages.push(data);save('browser',rows)
    if(!data?.cards||data.reason)throw Error(data?.reason||'Unsupported DOM')
    if(visited.has(data.url)&&!data.cards.length)break
    visited.add(data.url)
    const cards=data.cards.map((c:any)=>({...c,source:'career',sourceId:source.sourceId,sourceListingUrl:data.url,company:source.companyName,originalTitle:c.title,vacancyUrl:c.url,rawCardText:c.raw,sourceEvidence:{searchUrl:data.url,card:c}}))
    for(const c of cards)c.internalVacancyId=session.save(c,'acceptance')
    for(const c of cards.filter((c:any)=>direct(c.url,data.url)&&!/multitrack/i.test(c.title)).sort((a:any,b:any)=>Number(/разработчик|инженер|developer/i.test(b.title))-Number(/разработчик|инженер|developer/i.test(a.title))).slice(0,3)){
     const a:any={id:c.internalVacancyId,url:c.url,title:c.title}
     row.attempts.push(a)
     try{
      await tabs.detail(c.url,async page=>{
       a.pageId=page
       const d=await extract(client,page,c)
       a.result=d;save('browser',rows)
       a.savedId=session.save({...c,...d},'acceptance')
      })
      if(a.result?.canonicalUrl&&a.savedId)break
     }catch(e){a.error=String(e);tabs.check()}
    }
    if(row.attempts.length||row.attempts.some((a:any)=>a.savedId)||!data.listing||visited.has(data.listing))break
    await client.navigatePage(id,data.listing)
   }
  }catch(e){row.error=String(e)}finally{await tabs.cleanup();row.tabs=tabs.metrics();save('browser',rows)}
 }
}finally{session.finish(rows.filter(r=>!r.attempts.some((a:any)=>a.savedId)).map(r=>r.domain));session.close();process.stdin.pause();console.log(root)}
