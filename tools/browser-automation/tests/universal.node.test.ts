import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {direct,validateDetail,batches} from '../src/job-detail.ts'
import {PersistentSearch} from '../src/persistent-search.ts'
import {runMcpScrape} from '../src/mcp-scrape.ts'
const listing='https://example.test/careers/'
const card={company:'Bank',source:'career',sourceListingUrl:listing,originalTitle:'CTO',vacancyUrl:'../job/1'}
const descriptionRaw='Наша команда развивает банковские продукты и платёжную инфраструктуру.\nОбязанности\nУправлять командой разработки\nТребования\nОпыт работы с Python и SQL'
const data={url:'https://ats.test/jobs/45?code=unique#role-5',title:'CTO',company:'Bank',descriptionRaw,method:'DOM'}
const detail=validateDetail(card,data)
test('relative vacancyUrl',()=>assert.equal(direct(card.vacancyUrl,listing),'https://example.test/job/1'))
test('SPA keeps hash identity',()=>assert.equal(direct('#/job/123',listing),listing+'#/job/123'))
test('keep vacancy parameters and drop only tracking',()=>assert.equal(direct('https://a.test/job/1?ref=1&code=2&utm_source=x&from=b&query=3'),'https://a.test/job/1?ref=1&code=2&from=b&query=3'))
test('no href modal cannot use listing URL',()=>assert.equal(validateDetail(card,{...data,modal:true,url:listing}).directUrlStatus,'DIRECT_URL_UNAVAILABLE'))
test('ATS identity confirmed',()=>assert.equal(detail.canonicalUrl,data.url))
test('reject wrong employer and position',()=>{
 assert.throws(()=>validateDetail(card,{...data,company:'Other'}))
 assert.throws(()=>validateDetail(card,{...data,title:'CIO'}))
})
test('batch remainder',()=>assert.deepEqual([...batches([1,2,3],2)],[[1,2],[3]]))
test('persistence through reports',async t=>{
 const root=mkdtempSync(resolve(tmpdir(),'registry-'))
 const s=new PersistentSearch(root,'audit')
 try{
  const id=s.save(card)
  s.save({...card,...detail,internalVacancyId:id})
  s.save({...card,...detail,internalVacancyId:id})
  s.save(card)
  s.save({...card,vacancyUrl:'/job/2'})
  const report=s.finish(),r=report.records.find(r=>r.vacancyId===id)
  const file=(ext:string)=>readFileSync(resolve(root,'unified-search-results.'+ext),'utf8')
  await t.test('DB stores full description',()=>assert.equal(JSON.parse(String(s.store.db.prepare('select payload from vacancies where internalVacancyId=?').get(id)!.payload)).descriptionRaw,descriptionRaw))
  assert.ok(r.descriptionSummary.includes('Управлять командой разработки'))
  await t.test('Chat includes description',()=>assert.ok(report.allChatPages[0].includes(r.descriptionSummary)))
  await t.test('Markdown includes description',()=>assert.ok(file('md').includes(r.descriptionSummary)))
  await t.test('HTML includes full description',()=>assert.ok(file('html').includes(descriptionRaw)))
  await t.test('two jobs and repeated enrichment',()=>assert.equal(report.records.length,2))
  await t.test('UNKNOWN remains reviewable',()=>assert.equal(r.shortlistStatus,'NEEDS_REVIEW'))
  await t.test('preserves score and requirements',()=>{assert.equal(typeof r.fitScore,'number');assert.deepEqual(r.requiredSkills,['Python','SQL'])})
  await t.test('redirect retained after rediscovery',()=>assert.equal(r.canonicalUrl,data.url))
 }finally{s.close()}
})
test('corporate MCP drains all batches including a modal and closes pages',async()=>{
 const root=mkdtempSync(resolve(tmpdir(),'mcp-'))
 const s=new PersistentSearch(root,'portal')
 const urls=new Map<number,string>()
 let next=0
 const client:any={connect:async()=>{},disconnect:async()=>{},listPages:async()=>[...urls.keys()],newPage:async(url:string)=>{urls.set(++next,url);return {pageId:next}},navigatePage:async(id:number,url:string)=>urls.set(id,url),closeOwnedPage:async(id:number)=>urls.delete(id),
 evaluateScript:async(id:number,script:string)=>{
 if(script.includes('portalDom'))return {url:listing,count:3,cards:[{title:'CTO',url:'/job/1'},{title:'CTO',url:'/job/2'},{title:'CTO',raw:'CTO',interactive:true,cardId:'3'}]}
 if(script.includes('items.length'))return true
 return {...data,url:urls.get(id),modal:urls.get(id)===listing}
 }}
 try{
 const errors=await runMcpScrape(s,{sourceRegistry:[{sourceId:'test',companyName:'Bank',suppliedUrl:listing}],queries:['CTO'],maxDetails:1},client)
 const report=s.finish(errors)
 assert.deepEqual(errors,[])
 assert.equal(report.records.length,3)
 assert.ok(report.records.every(r=>r.descriptionRaw===descriptionRaw))
 assert.equal(urls.size,0)
 }finally{s.close()}
})

test('catalog and generic search links never identify a position',()=>{
 for(const url of ['https://example.test','https://example.test/careers/','https://example.test/jobs#job-listings','https://example.test/search/vacancy?text=CTO','https://example.test/jobs/search/?keywords=Director'])assert.equal(direct(url),null)
})
test('JSON-LD has priority and a truncated extract is not accepted as complete',()=>{
 const structured={...data,descriptionRaw:'Оригинал. '+descriptionRaw,method:'JobPosting'}
 assert.equal(validateDetail(card,{...data,postings:[structured]}).descriptionRaw,structured.descriptionRaw)
 assert.throws(()=>validateDetail(card,{...data,descriptionRaw:'x'.repeat(1997)+'...'}))
})
test('full registry pagination is independent of IT and application filters',()=>{
 const root=mkdtempSync(resolve(tmpdir(),'pages-')),s=new PersistentSearch(root,'pages')
 try{
  for(let i=0;i<22;i++)s.save({...card,originalTitle:'Sales',vacancyUrl:'/role/'+i})
  const result=s.finish()
  assert.equal(result.allChatPages.length,3)
  assert.equal(result.dailyList.length,0)
  assert.equal(result.activeShortlist.length,0)
  assert.match(result.allChatPages[2],/^22\. /m)
 }finally{s.close()}
})

test('preserve employer attribution on a shared portal',()=>{
 const r=validateDetail({...card,company:'Company Bank — публикуется на общем портале Company',sourceListingUrl:'https://company.test/jobs'},{...data,company:'Company',url:'https://company.test/job/55'})
 assert.equal(r.company,'Company')
 assert.match(r.sourceName,/Company Bank/)
})
test('source-specific failures are retained for review and do not erase full text',()=>{
 const root=mkdtempSync(resolve(tmpdir(),'pending-')),s=new PersistentSearch(root,'queue')
 try{
  const id=s.save(card)
  s.store.detailFailure(s.runId,id,'Title mismatch')
  assert.equal(s.store.report(s.runId).records[0].missingReasons.descriptionRaw,'Title mismatch')
  s.save({...card,...detail,internalVacancyId:id})
  assert.equal(s.store.pending().length,0)
  assert.equal(s.finish().records[0].descriptionRaw,descriptionRaw)
 }finally{s.close()}
})

test('extract requirements and responsibilities from flattened JobPosting text',async()=>{
 const {vacancyFacts}=await import('../src/vacancy-facts.ts')
 const r=vacancyFacts({descriptionRaw:'Overview Position Details Build cloud services Mandatory Qualifications: Python Desired Qualifications: AWS'})
 assert.deepEqual(r.requirements,['Python'])
 assert.deepEqual(r.responsibilities,['Build cloud services'])
})
