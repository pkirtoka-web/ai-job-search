import {BrowserTabManager} from './browser-tab-manager.ts'
import {readFeedCoverage} from './linkedin-feed.ts'
import { ChromeDevToolsMcpClient } from './mcp-client.ts'
import { decodeEvidence } from './vacancy-import.ts'
import type { PersistentSearch } from './persistent-search.ts'
import { CareerPortalExecutor } from './career-portal-executor.ts'
import { normalize } from './vacancy-store.ts'
import { feedFailure, feedPlan, saveFeedBatch, type FeedStep } from './linkedin-feed.ts'
import { linkedInFeedScript } from './linkedin-feed-dom.ts'
import { checkLinkedInLocation, DEFAULT_LINKEDIN_LOCATIONS, LINKEDIN_LOCATION_EXPRESSION, linkedInJobsUrl } from './linkedin-geography.ts'

export function pageIdFromResult(r:any):number {const direct=r.pageId??r.id;if(Number.isFinite(Number(direct)))return Number(direct);const text=r.content?.map((c:any)=>c.text??'').join('\n')??'';const matches=[...text.matchAll(/(?:^|\n)(\d+):[^\n]*\[selected\]/g)];if(matches.length)return Number(matches.at(-1)![1]);throw new Error('MCP new_page returned no page ID')}
export const CARD_SCRIPT=`async () => {
 await new Promise(r=>setTimeout(r,1100));
 const source=location.hostname.includes('hh.ru')?'hh':'linkedin';
 const nodes=source==='hh'?[...document.querySelectorAll('a[href*="/vacancy/"]')].filter(a=>/\\/vacancy\\/\\d/.test(a.href)):[...document.querySelectorAll('[componentkey^="job-card-component-ref-"]')];
 if(!nodes.length&&source==='linkedin')nodes.push(...document.querySelectorAll('a[href*="/jobs/view/"]'));
 return {url:location.href,visibleLocation:source==='linkedin'? ${LINKEDIN_LOCATION_EXPRESSION}:null,
  explicitEmpty:source==='linkedin'&&[...document.querySelectorAll('main h1, main h2, [role="main"] h1, [role="main"] h2, .jobs-search-no-results-banner')].some(e=>/^(?:no (?:matching )?(?:jobs|results)(?: found)?|не найдено вакансий|вакансии не найдены)(?:[.!]|$)/i.test(e.innerText.trim())),cards:[...new Map(nodes.map((e,i)=>{const key=e.getAttribute('componentkey');const a=e.matches('a')?e:e.querySelector('a[href]');const id=key?.split('-').pop()??a?.href.match(/(?:vacancy|jobs\\/view)\\/(\\d+)/)?.[1];const text=e.innerText;const lines=text.split(/\\n+/).filter(Boolean);return [id??a?.href??i,{source,externalVacancyId:id??null,url:a?.href??null,title:lines[0]?.replace(/^Selected, /,'').replace(/ \\(Verified job\\)/,''),rawCardText:text,...(source==='linkedin'&&lines.some(l=>l.trim()==='Saved')?{applicationStatus:'SAVED',applicationStatusEvidence:'LinkedIn card: Saved'}:{}),publicationDateRaw:text.match(/\\b\\d+\\s+(?:hour|day|week)s? ago\\b/i)?.[0]??null,sourceEvidence:{searchUrl:location.href,cardIndex:i,text},company:source==='linkedin'?lines[(lines[1]?.trim()===lines[0]?.replace(/^Selected, /,'').replace(/ \\(Verified job\\)/,'').trim())?2:1]??null:e.closest('[data-qa="vacancy-serp__vacancy"],.vacancy-serp-item')?.querySelector('a[href*="/employer/"]')?.innerText??null,location:source==='linkedin'?lines[(lines[1]?.trim()===lines[0]?.replace(/^Selected, /,'').replace(/ \\(Verified job\\)/,'').trim())?3:2]??null:null}]})).values()]}
}`
export async function runMcpScrape(session:PersistentSearch,config:any,client=new ChromeDevToolsMcpClient()){
 const errors:any[]=[];const tabs:BrowserTabManager=config.tabs??new BrowserTabManager(client,session.runId)
 const detail=async(r:any)=>{if(!r.canonicalUrl&&!r.url)return;await tabs.detail(r.canonicalUrl??r.url,async page=>{const result=decodeEvidence(await client.evaluateScript(page,`() => ({url:location.href,title:document.querySelector('h1')?.innerText,descriptionText:(document.querySelector('[data-qa="vacancy-description"],.jobs-description,.description')??document.querySelector('main')??document.body).innerText})`));if(!result?.descriptionText)throw new Error('Detail unavailable');if(/captcha|access denied|sign in to linkedin|unusual activity/i.test(result.descriptionText))throw new Error('SOURCE_UNAVAILABLE');session.save({...r,...result,descriptionRaw:result.descriptionText,canonicalUrl:r.canonicalUrl??r.url,enrichmentStatus:'COMPLETE'},config.query)})}
 try{
  try{if(!config.tabs){await client.connect();await tabs.start()}}catch(e){errors.push({status:'MCP_UNAVAILABLE',error:String(e)});return errors}
  if(config.continue){for(const r of session.store.pending(config.maxDetails??5)){try{
   session.store.db.prepare('UPDATE enrichment_queue SET attempts=attempts+1 WHERE internalVacancyId=?').run(r.internalVacancyId)
   if(!r.canonicalUrl){const searchUrl=r.sourceEvidence?.searchUrl;if(!searchUrl)throw new Error('IDENTITY_UNRESOLVED: no observed search URL')
    const page=await tabs.listing(searchUrl);const ev=decodeEvidence(await client.evaluateScript(page,CARD_SCRIPT))
    const matches=(ev.cards??[]).filter((c:any)=>c.externalVacancyId&&normalize(c.title)===normalize(r.originalTitle)&&normalize(c.company)===normalize(r.company)&&normalize(c.location)===normalize(r.location))
    if(matches.length!==1||!session.store.resolveIdentity(r.internalVacancyId,matches[0]))throw new Error('NEEDS_REVIEW: identity not uniquely resolved')
    Object.assign(r,JSON.parse((session.store.db.prepare('SELECT payload FROM vacancies WHERE internalVacancyId=?').get(r.internalVacancyId) as any).payload))
   }
   session.save(r,'continue');await detail(r)
  }catch(e){session.store.db.prepare('UPDATE enrichment_queue SET error=? WHERE internalVacancyId=?').run(String(e),r.internalVacancyId);errors.push({source:r.source,error:String(e)})}}return errors}
  if(config.sourceRegistry?.length){
   const executor=new CareerPortalExecutor(client,async cards=>{for(const r of cards)session.save({...r,source:'career',url:r.vacancyUrl,company:(config.sourceRegistry as any[]).find(s=>s.sourceId===r.sourceId)?.companyName},r.queryId)},tabs)
   for(const source of config.sourceRegistry){tabs.check()
    if(source.executionStatus==='ALIAS'||source.executionStatus==='REFERENCE_ONLY')continue
    if(!source.suppliedUrl){errors.push({source:source.companyName,status:'URL_UNVERIFIED'});continue}
    try{const execution=await executor.execute({sourceId:source.sourceId,portalId:source.portalId,companyName:source.companyName,url:source.suppliedUrl,cardSelector:''},session.runId,config.queries??[config.query],config.maxDetails??5)
     config.onExecution?.(execution)
     for(const d of execution.detailPages){const card=execution.rawCards.find(r=>r.vacancyUrl===d.url);session.save({...card,source:'career',company:source.companyName,url:d.url,descriptionText:d.originalDescription},config.query)}
     if(execution.errors.length||!execution.status.startsWith("SEARCHED_"))errors.push({source:source.companyName,status:execution.status,errors:execution.errors,limitation:!execution.rawCards.length?'No vacancy cards on inspected page; deeper portal navigation not inferred':undefined})
    }catch(e){errors.push({source:source.companyName,status:'SOURCE_UNAVAILABLE',error:String(e)})}
   }
  }
  for(const channel of config.channels??[]){try{
   tabs.sourceId=channel;tabs.check()
   if(channel==='LINKEDIN_JOBS'){
    const scopes=config.linkedinLocations??DEFAULT_LINKEDIN_LOCATIONS
    const allIds=new Set<string>()
    const locations:Record<string,any>={}
    let totalPages=0
    const locationErrors:any[]=[]
    for(const scope of scopes){tabs.check()
     const limit=Math.min(2,config.maxSearchPages??config.maxPages??2)
     const requestedSearchUrl=linkedInJobsUrl(config.query,scope)
     const ids=new Set<string>()
     let pages=0, visibleLocation:string|null=null, observedSearchUrl:string|null=null
     let locationEvidence:"UI"|"URL"|null=null
     let failure:string|null=null
     try{
      const page=await tabs.listing(requestedSearchUrl)
      for(let p=0;p<limit;p++){tabs.check()
       if(p)await client.navigatePage(page,linkedInJobsUrl(config.query,scope,p))
       const ev=decodeEvidence(await client.evaluateScript(page,CARD_SCRIPT))
       config.onPage?.(ev,scope.label)
       if(!Array.isArray(ev?.cards))throw new Error('SOURCE_UNAVAILABLE: malformed card extraction')
       visibleLocation=ev.visibleLocation??null
       observedSearchUrl=ev.url??null
       locationEvidence=checkLinkedInLocation(scope,observedSearchUrl,visibleLocation)
       if(!locationEvidence)throw new Error('LOCATION_UNVERIFIED: LinkedIn did not confirm the requested geography')
       if(!ev.cards.length&&!ev.explicitEmpty)throw new Error('SOURCE_UNAVAILABLE: no cards and no explicit empty-results message')
       for(const card of ev.cards){
        const id=session.save({...card,enrichmentStatus:'PENDING',sourceEvidence:{...card.sourceEvidence,searchUrl:observedSearchUrl,requestedLocation:scope.label,visibleLocation,locationEvidence}},config.query)
        ids.add(id); allIds.add(id)
       }
       pages++
       if(ev.explicitEmpty&&!ev.cards.length)break
      }
     }catch(e){
      failure=String(e)
      locationErrors.push({requestedLocation:scope.label,status:pages?'PARTIAL':'SOURCE_UNAVAILABLE',error:failure})
     }
     totalPages+=pages
     locations[scope.key]={requestedLocation:scope.label,geoId:scope.geoId??null,requestedSearchUrl,
       observedSearchUrl,visibleLocation,locationEvidence,pages,observed:pages?ids.size:null,
       status:failure?(pages?'PARTIAL':'SOURCE_UNAVAILABLE'):'BOUNDED',...(failure?{error:failure}:{})}
     session.store.sourceCoverage(session.runId,channel,{locations:{...locations},pages:totalPages,
       observed:totalPages?allIds.size:undefined,status:locationErrors.length?(totalPages?'PARTIAL':'SOURCE_UNAVAILABLE'):'BOUNDED'})
    }
    if(locationErrors.length) errors.push({channel,status:totalPages?'PARTIAL':'SOURCE_UNAVAILABLE',locations:locationErrors})
    // Enrich each unique LinkedIn job at most once, using one channel-wide detail budget.
    let details=0
    for(const id of allIds){
     if(details>=(config.maxDetails??5))break
     const row:any=session.store.db.prepare('SELECT payload FROM vacancies WHERE internalVacancyId=?').get(id)
     const record=JSON.parse(row.payload)
     if(record.relevanceStatus==='REJECTED')continue
     details++
     try{await detail(record)}catch(e){errors.push({channel,internalVacancyId:id,error:String(e)})}
    }
    continue
   }

   if(channel==='LINKEDIN_FEED'){
    const plan=feedPlan(session.root,config.maxFeedScrolls)
    const previous=readFeedCoverage(session)
    let next:FeedStep|null=previous?previous.next:{url:plan.url,step:0}
    let pageId:number|undefined
    while(next){
     let result:unknown, error:string|undefined
     try{
      tabs.check();if(next.step===0||!pageId){
       pageId=await tabs.listing(next.url)
      }
      result=await client.evaluateScript(pageId!,linkedInFeedScript(next.step>0))
     }catch(e){tabs.check();error=String(e)}
     config.onPublications?.(next.url,next.step,decodeEvidence(result));const coverage=saveFeedBatch(session,plan,{...next,result,error})
     next=coverage.next
     const failure=feedFailure(coverage)
     if(!next&&failure)errors.push(failure)
    }
    continue
   }

   const url=channel==='HH'?`https://hh.ru/search/vacancy?text=${encodeURIComponent(config.query)}&order_by=publication_time&search_period=14`:`https://www.linkedin.com/search/results/content/?keywords=${encodeURIComponent(config.query)}`
   const page=await tabs.listing(url)
   if(channel==='LINKEDIN_POSTS'){const ev=decodeEvidence(await client.evaluateScript(page,linkedInFeedScript(false)))??{posts:[]}; config.onPublications?.(url,0,ev);for(const p of ev.posts??[])session.store.lead(session.runId,{...p,channel,sourceEvidence:ev.url,sourceIdentificationStatus:p.originalPostUrl?'IDENTIFIED_URL':p.authorFullName?'IDENTIFIED_AUTHOR_ONLY':'UNVERIFIED',verificationStatus:'UNVERIFIED'});session.store.sourceCoverage(session.runId,channel,{observed:ev.posts?.length||null,status:ev.posts?.length?'BOUNDED':'SOURCE_UNAVAILABLE'});if(!ev.posts?.length)errors.push({channel,status:'SOURCE_UNAVAILABLE',error:'No identifiable post containers; no vacancy claim made'});continue}
   const observed=new Set<string>();let details=0, pages=0, visibleLocation:string|null=null, observedSearchUrl:string|null=null
   for(let p=0;p<(config.maxSearchPages??config.maxPages??2);p++){
    tabs.check();if(p)await client.navigatePage(page,url+(channel==='HH'?`&page=${p}`:`&start=${p*25}`))
    const ev=decodeEvidence(await client.evaluateScript(page,CARD_SCRIPT));config.onPage?.(ev);if(!Array.isArray(ev?.cards))throw new Error('SOURCE_UNAVAILABLE: malformed card extraction')
    const ids=ev.cards.map((r:any)=>session.save({...r,enrichmentStatus:'PENDING'},config.query))
    if(!ev.cards.length&&!ev.explicitEmpty){if(!pages)throw Error('SOURCE_UNAVAILABLE: no confirmed results');break}
    pages++; ids.forEach((id:string)=>observed.add(id)); visibleLocation=ev.visibleLocation??visibleLocation; observedSearchUrl=ev.url??observedSearchUrl
    session.store.sourceCoverage(session.runId,channel,{observed:observed.size,pages,status:'BOUNDED',requestedLocation:config.location??null,visibleLocation,observedSearchUrl})
    // Persist the entire observed page before any detail navigation.
    for(const id of [...new Set(ids)] as string[]){if(details>=(config.maxDetails??5))break;const row:any=session.store.db.prepare('SELECT payload FROM vacancies WHERE internalVacancyId=?').get(id);const r=JSON.parse(row.payload);if(r.relevanceStatus==='REJECTED')continue;details++;try{await detail(r)}catch(e){errors.push({channel,internalVacancyId:id,error:String(e)})}}
   }
  }catch(e){session.store.sourceCoverage(session.runId,channel,{status:'SOURCE_UNAVAILABLE'});errors.push({channel,status:'SOURCE_UNAVAILABLE',error:String(e)})}finally{await tabs.cleanup()}}
 }finally{try{await tabs.cleanup()}finally{if(!config.tabs)await client.disconnect()}}
 return errors
}
