import {batches,direct,extract} from './job-detail.ts'
import type { ChromeDevToolsMcpClient } from "./mcp-client.ts"
import { classifyRole } from "./extraction.ts"

export type RawCareerCard = { rawCardId: string; sourceId: string; portalId: string; queryId: string; runId: string; originalTitle: string; vacancyUrl: string | null; rawCardText: string; observedAt: string }
export type PortalConfig = { sourceId: string; portalId: string; companyName: string; url: string; searchInput?: string; searchSubmit?: string; cardSelector: string; titleSelector?: string }
export type PortalExecution = { config: PortalConfig; runId: string; actualUrlOpened: string; finalUrl: string; pageTitle: string; executedQueries: string[]; skippedQueries: string[]; rawCards: RawCareerCard[]; detailPages: Array<{ url: string; originalDescription: string; observedAt: string }>; searchEvidence:any[]; searchMethod:string; pagesVisited:number; status: string; errors: string[] }


import {BrowserTabManager} from './browser-tab-manager.ts'
import {portalDom} from './portal-dom.ts'
import {decodeEvidence} from './decode-evidence.ts'
export function termMatch(text:string,term:string){
 const escaped=term.trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
 return !!escaped&&new RegExp('(?<![\\p{L}\\p{N}])'+escaped+'(?![\\p{L}\\p{N}])','iu').test(text)
}
export function failure(e:unknown){
 const s=String(e)
 return /timed?[ _]?out|timeout/i.test(s)?'TIMEOUT':/captcha/i.test(s)?'CAPTCHA':/access.denied|forbidden/i.test(s)?'ACCESS_DENIED':/auth.required/i.test(s)?'AUTH_REQUIRED':'SOURCE_UNAVAILABLE'
}
export class CareerPortalExecutor {
 browser:any
 persist:(cards:RawCareerCard[])=>Promise<void>
 manager?:BrowserTabManager
 onDetail?:(card:any,detail:any)=>void
 onFailure?:(card:any,error:string)=>void
 constructor(browser:ChromeDevToolsMcpClient,persist:(cards:RawCareerCard[])=>Promise<void>,manager?:BrowserTabManager){
  this.browser=browser;this.persist=persist;this.manager=manager
 }
 async execute(config:PortalConfig,runId:string,queries:string[],maxDetails=1,maxPages=12):Promise<PortalExecution>{
  const tabs=this.manager??new BrowserTabManager(this.browser,runId)
  const out:PortalExecution={runId,config,actualUrlOpened:'',finalUrl:'',pageTitle:'',executedQueries:[],skippedQueries:[],rawCards:[],detailPages:[],errors:[],status:'NOT_ATTEMPTED',searchEvidence:[],searchMethod:'none',pagesVisited:0}
  const seen=new Set<string>(), matches=new Map<string,RawCareerCard>()
  let complete=true
  try{
   if(!this.manager)await tabs.start()
   tabs.sourceId=config.sourceId
   const id=await tabs.listing(config.url)
   out.actualUrlOpened=config.url
   const read=async(action='read',query='')=>{
    tabs.check()
    const evaluate=async()=>decodeEvidence(await this.browser.evaluateScript(id,'() => ('+portalDom.toString()+')('+JSON.stringify(action)+','+JSON.stringify(query)+','+JSON.stringify(config.cardSelector)+')'))
    let data
    try{data=await evaluate()}catch(error){
     if(!/context.*destroyed|navigation|same JavaScript world|reading 'innerText'/i.test(String(error)))throw error
     tabs.check()
     await new Promise(resolve=>setTimeout(resolve,1300))
     data=decodeEvidence(await this.browser.evaluateScript(id,'() => ('+portalDom.toString()+')("read","","")'))
    }
    if(typeof data==='string')data=JSON.parse(data)
    if(Array.isArray(data))data={cards:data,url:config.url,count:data.length}
    if(data?.reason&&!data.url)throw Error(data.reason+' '+(data.detail||''))
    if(!data?.url||!Array.isArray(data.cards))throw Error(data?.failed||'Empty or malformed DOM')
    out.finalUrl=data.url;out.pageTitle=data.title||''
    out.pagesVisited++
    if(data.reason)throw Error(data.reason+' '+out.pageTitle.slice(0,90))
    const batch=data.cards.map((r:any,i:number)=>({...r,rawCardId:[runId,config.sourceId,query||queries[0],...(out.pagesVisited===1?[]:[out.pagesVisited]),i].join(':'),sourceId:config.sourceId,portalId:config.portalId,queryId:query||'catalog',runId,originalTitle:r.title,sourceListingUrl:data.url,company:config.companyName,source:'career',originalUrl:r.url,vacancyUrl:direct(r.url,data.url),evidenceKey:r.cardId?config.sourceId+':'+r.cardId:undefined,rawCardText:r.raw??r.title,observedAt:new Date().toISOString(),sourceEvidence:{searchUrl:data.url,query,action,index:i}}))
    if(batch.length)await this.persist(batch)
    for(const c of batch){
     const key=c.vacancyUrl||c.evidenceKey||c.rawCardText
     if(!seen.has(key)){seen.add(key);out.rawCards.push(c)}
     if(queries.some(q=>termMatch(c.originalTitle,q))||classifyRole(c.originalTitle)!=='REJECTED')matches.set(key,c)
    }
    out.searchEvidence.push({url:data.url,query,action,count:batch.length,total:data.count,empty:data.empty,examples:batch.map((c:any)=>c.vacancyUrl).filter(Boolean).slice(0,3)})
    return data
   }
   const go=async(url:string,q='')=>{await this.browser.navigatePage(id,url,18000);return read('read',q)}
   let page=await read()
   const visited=new Set<string>([page.url])
   for(let depth=0;depth<3&&!page.cards.length&&page.listing&&!visited.has(page.listing);depth++){
    visited.add(page.listing);page=await go(page.listing)
   }
   const catalog=page
   const native=!!catalog.input
   if(!native&&!catalog.cards.length&&(!catalog.empty||!/job|vacanc|career|ваканс/i.test(catalog.title+' '+catalog.url))){
    out.status=/jobs|vacanc|ваканс/i.test(page.title||'')?'SEARCH_NOT_IMPLEMENTED':'LISTING_NOT_FOUND'
    out.errors.push('No identifiable job listing, search control or explicit empty state')
    return out
   }
   out.searchMethod=native?(catalog.searchUrl?'SEARCH_URL':'NATIVE_FORM'):'LOCAL_CATALOG'
   const fingerprint=(p:any)=>JSON.stringify([p.cards.map((r:any)=>r.url||r.title),p.empty])
   for(const q of native?queries:['']){
    try{
     if(native){
      if(page.url!==catalog.url&&!catalog.searchUrl)page=await go(catalog.url)
      const before=fingerprint(page)
      if(catalog.searchUrl) page=await go(catalog.searchUrl.replace('QUERY_VALUE',encodeURIComponent(q)),q)
      else{
       try{page=await read('query',q)}catch(e){
        if(!/context.*destroyed|navigation/i.test(String(e)))throw e
        page=await read('read',q)
       }
      }
      const inUrl=[...new URL(page.url).searchParams.values()].includes(q)
      if(!inUrl&&(page.value!==q||before===fingerprint(page)))throw Error('No confirmed result update for '+q)
     }
     const keys=new Set<string>()
     let done=false
     for(let n=0;n<maxPages;n++){
      const prev=keys.size
      for(const r of page.cards)keys.add(r.url||r.raw||r.title)
      if(page.busy||(!keys.size&&!page.empty))break
      if(page.empty&&!keys.size){done=true;break}
      if(!page.next&&page.count===keys.size){done=true;break}
      if(n&&prev===keys.size){done=!page.next&&!page.pagination&&!page.count&&keys.size>0;break}
      if(n+1===maxPages)break
      page=await read(page.next?'next':'scroll',q)
     }
     if(!done){complete=false;out.errors.push('Incomplete listing or pagination '+q)}
     if(native)out.executedQueries.push(q)
     else if(done)for(const term of queries){
      const hits=out.rawCards.filter(c=>termMatch(c.originalTitle,term))
      const count=hits.length
      out.searchEvidence.push({action:'local',query:term,count,matchExamples:hits.slice(0,3).map(c=>c.originalTitle),url:page.url,catalogSize:keys.size})
      out.executedQueries.push(term)
     }
    }catch(e){complete=false;out.errors.push(String(e));tabs.check();if(/CAPTCHA|ACCESS_DENIED|AUTH_REQUIRED/.test(String(e)))throw e}
   }
   if(!matches.size&&native&&out.searchEvidence.some(e=>e.query&&e.count>0))complete=false
   if(!complete&&!out.errors.length)out.errors.push('Unverified matches')
   if(!native&&complete&&matches.size&&!out.searchEvidence.some(e=>e.action==='local'&&e.count>0)){
    complete=false;out.errors.push('Related titles only, no explicit term match')
   }
   out.status=!complete?'PARTIAL_SEARCH':matches.size?'SEARCHED_WITH_RESULTS':'SEARCHED_NO_MATCH'
   if(maxDetails>0)for(const batch of batches(matches.values(),maxDetails))for(const card of batch){
    tabs.check()
    try{
     const c:any=card
     if(!card.vacancyUrl&&!c.interactive)throw Error('DIRECT_URL_UNAVAILABLE')
     const url=card.vacancyUrl||c.sourceListingUrl
     await tabs.detail(url,async detail=>{
      if(!card.vacancyUrl){
       const click=async(raw:string)=>{
        const items=Array.from(document.querySelectorAll<HTMLElement>('[data-job-id],[data-vacancy-id],.job-card,.vacancy-card,[onclick]')).filter(e=>e.innerText.trim()===raw)
        if(items.length!==1||items[0].closest('form,button[aria-pressed]')||items[0].matches('a[target=_blank]'))return false
        const item=items[0]
        if(item.querySelector('a[target=_blank]')||/window\.open|submit\(|saveJob|applyNow/i.test(item.getAttribute('onclick')||''))return false
        item.click()
        await new Promise(r=>setTimeout(r,900))
        return true
       }
       try{if(decodeEvidence(await this.browser.evaluateScript(detail,'async ()=>('+click.toString()+')('+JSON.stringify(c.rawCardText)+')'))!==true)throw Error('DIRECT_URL_UNAVAILABLE')}
       catch(e){if(!/context.*destroyed|navigation/i.test(String(e)))throw e}
      }
      const d=await extract(this.browser,detail,c)
      this.onDetail?.(c,d)
      out.detailPages.push({url:d.canonicalUrl||'',originalDescription:d.descriptionRaw,observedAt:new Date().toISOString()})
     })
    }catch(e){this.onFailure?.(card,String(e));out.errors.push(String(e));out.status='PARTIAL_SEARCH';tabs.check()}
   }
  }catch(e){out.errors.push(String(e));out.status=out.rawCards.length?'PARTIAL_SEARCH':failure(e)}
  finally{
   out.skippedQueries=queries.filter(q=>!out.executedQueries.includes(q))
   await tabs.cleanup()
  }
  return out
 }
}
