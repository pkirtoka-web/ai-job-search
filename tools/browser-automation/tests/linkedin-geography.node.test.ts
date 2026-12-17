import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CARD_SCRIPT } from '../src/mcp-scrape.ts'
import { runScrapeCommand, routeScrapeArgs } from '../src/command-router.ts'
import { checkLinkedInLocation, DEFAULT_LINKEDIN_LOCATIONS, linkedInJobsUrl } from '../src/linkedin-geography.ts'

test('default URLs keep geography, query, window and pagination separate',()=>{
 const urls=DEFAULT_LINKEDIN_LOCATIONS.map(s=>new URL(linkedInJobsUrl('CTO & CIO',s,1)))
 assert.deepEqual(urls.map(u=>u.searchParams.get('geoId')),['104305776','92000000','101855366'])
 assert.deepEqual(urls.map(u=>u.searchParams.get('location')),['United Arab Emirates','Worldwide','Serbia'])
 assert.ok(urls.every(u=>u.searchParams.get('keywords')==='CTO & CIO'&&u.searchParams.get('start')==='25'&&u.searchParams.get('f_TPR')==='r1209600'))
 assert.ok(urls.every(u=>!u.searchParams.has('f_WT')),'Worldwide does not mean remote only')
 const ww=DEFAULT_LINKEDIN_LOCATIONS[1]
 assert.equal(checkLinkedInLocation(ww,urls[1],null),'URL')
 assert.equal(checkLinkedInLocation(ww,urls[1],'Worldwide'),'UI')
 assert.equal(checkLinkedInLocation(ww,urls[1],'United Arab Emirates'),null)
 assert.equal(checkLinkedInLocation(ww,urls[0],'Worldwide'),null)
 assert.equal(checkLinkedInLocation(ww,'https://www.linkedin.com/jobs/search/',null),null)
})
test('LinkedIn location options do not pollute the vacancy query',()=>{
 assert.deepEqual(routeScrapeArgs(['scrape','linkedin','--linkedin-location','Serbia','CTO','--linkedin-location','Worldwide']).linkedinLocations,['Serbia','Worldwide'])
 assert.equal(routeScrapeArgs(['scrape','linkedin','--linkedin-location','Serbia','CTO']).explicitQuery,'CTO')
 assert.throws(()=>routeScrapeArgs(['scrape','linkedin','--linkedin-location','--headless']))
})
function fakeBrowser(mode:'ok'|'wrong'|'empty'|'loading'){
 const pages=new Map<number,string>(), requested:URL[]=[]
 let next=0
 return {requested,client:{
  connect:async()=>{}, listPages:async()=>[], disconnect:async()=>{},closeOwnedPage:async()=>{},
  newPage:async(url:string)=>{pages.set(++next,url); requested.push(new URL(url)); return {pageId:next}},
  navigatePage:async(page:number,url:string)=>{pages.set(page,url);requested.push(new URL(url))},
  evaluateScript:async(page:number,script:string)=>{
   const url=pages.get(page)!
   if(script!==CARD_SCRIPT)return {url,posts:[]}
   const location=new URL(url).searchParams.get('location')
   const serbia=location==='Serbia'
   const ids=location==='Worldwide'?['401','402']:serbia?['402','403']:['401']
   const visibleLocation=serbia&&mode==='wrong'?'United Arab Emirates':location
   const cards=serbia&&(mode==='empty'||mode==='loading')?[]:ids.map(externalVacancyId=>({source:'linkedin',externalVacancyId,title:'CTO',sourceEvidence:{searchUrl:url}}))
   return {url,visibleLocation,cards,explicitEmpty:serbia&&mode==='empty'}
  }
 }}
}
test('canonical scrape keeps three evidence slices but deduplicates repeated vacancy IDs',async()=>{
 const root=mkdtempSync(join(tmpdir(),'linkedin-geographies-')), f=fakeBrowser('ok')
 const input=join(root,'search.json')
 const {writeFileSync}=await import('node:fs')
 writeFileSync(input,JSON.stringify({channels:['LINKEDIN_JOBS'],maxDetails:0}))
 const report=await runScrapeCommand(['scrape',input,'CTO'],{root,client:f.client})
 const cov=report.coverage.LINKEDIN_JOBS
 assert.deepEqual(Object.values(cov.locations).map((l:any)=>[l.pages,l.observed]),[[2,1],[2,2],[2,2]])
 assert.equal(cov.observed,3)
 assert.equal(report.records.length,3)
 assert.equal(report.metrics.databaseSize,3)
 assert.equal(report.status,'COMPLETED')
 assert.deepEqual(f.requested.map(u=>u.searchParams.get('location')),['United Arab Emirates','United Arab Emirates','Worldwide','Worldwide','Serbia','Serbia'])
 const {VacancyStore}=await import('../src/vacancy-store.ts')
 const db=new VacancyStore(join(root,'job_scraper','vacancies.sqlite'))
 try{
  const locations=db.db.prepare("SELECT DISTINCT json_extract(evidence, '$.requestedLocation') AS location FROM discovery_evidence").all().map(x=>x.location)
  assert.deepEqual(new Set(locations),new Set(['United Arab Emirates','Worldwide','Serbia']))
 }finally{db.close()}
})
for(const mode of ['wrong','loading','empty'] as const)test(`single-scope override reports Serbia ${mode} correctly`,async()=>{
 const root=mkdtempSync(join(tmpdir(),'linkedin-geography-')), f=fakeBrowser(mode)
 const {writeFileSync}=await import('node:fs')
 const input=join(root,'search.json')
 writeFileSync(input,JSON.stringify({channels:['LINKEDIN_JOBS'],maxDetails:0,linkedinLocations:['Worldwide']}))
 const report=await runScrapeCommand(['scrape',input,'--linkedin-location','Serbia','CTO'],{root,client:f.client})
 const region=report.coverage.LINKEDIN_JOBS.locations.serbia
 assert.ok(f.requested.every(u=>u.searchParams.get('location')==='Serbia'))
 assert.equal(region.status,mode==='empty'?'BOUNDED':'SOURCE_UNAVAILABLE')
 assert.equal(region.observed,mode==='empty'?0:null)
 assert.equal(report.records.length,0)
})

test('a blocked Worldwide result does not block the independent Serbia pass',async()=>{
 const root=mkdtempSync(join(tmpdir(),'linkedin-independent-geographies-')), f=fakeBrowser('ok')
 const {writeFileSync}=await import('node:fs')
 const input=join(root,'search.json')
 writeFileSync(input,JSON.stringify({channels:['LINKEDIN_JOBS'],maxDetails:0,maxPages:1}))
 const original=f.client.newPage
 f.client.newPage=async (url:string)=>{
  if(new URL(url).searchParams.get('location')==='Worldwide')throw new Error('fixture blocked')
  return original(url)
 }
 const report=await runScrapeCommand(['scrape',input,'CTO'],{root,client:f.client})
 const coverage=report.coverage.LINKEDIN_JOBS
 assert.equal(report.status,'PARTIAL')
 assert.equal(coverage.locations.uae.observed,1)
 assert.equal(coverage.locations.worldwide.observed,null)
 assert.equal(coverage.locations.serbia.observed,2)
 assert.equal(coverage.observed,3)
 assert.equal(report.metrics.sourceErrors,1)
})
