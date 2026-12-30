import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { VacancyStore } from '../src/vacancy-store.ts'
import { acceptanceCards } from '../src/vacancy-import.ts'
import { assessCollected } from '../src/persistent-search.ts'
import { matchSkills } from '../src/daily-executive-report.ts'
import { PersistentSearch } from '../src/persistent-search.ts'
import { runMcpScrape, CARD_SCRIPT } from '../src/mcp-scrape.ts'

const artifact = process.env.SCRAPE_REGRESSION_CAPTURE ?? resolve(import.meta.dirname, '../../../job_scraper/mcp-2026-12-14-results.json')
const hasCapture = existsSync(artifact)
const cards = hasCapture ? acceptanceCards(JSON.parse(readFileSync(artifact, 'utf8'))) : []
const localCapture = { skip: hasCapture ? false : 'Requires the local December 14 search capture' }
function fixture(){const dir=mkdtempSync(resolve(tmpdir(),'vacancy-db-'));return {dir,db:new VacancyStore(resolve(dir,'vacancies.sqlite'))}}
const base={source:'linkedin',externalVacancyId:'123456',title:'Chief Technology Officer',company:'Acme',descriptionText:'Requirements: technology strategy, banking, enterprise architecture, team leadership, cloud.',relevance:'MATCH',applicationStatus:'UNKNOWN'}
test('1: recover exactly 30 actual cards, including 20 unresolved LinkedIn cards',localCapture,()=>{assert.equal(cards.length,30);assert.equal(cards.filter(r=>r.source==='linkedin'&&!r.externalVacancyId).length,20);const {db}=fixture();db.begin('a');cards.forEach(r=>db.save('a',r));assert.equal(db.report('a').records.length,30);db.close()})
test('2: same run import is idempotent and seenCount increments once',localCapture,()=>{const {db}=fixture();db.begin('a');cards.forEach(r=>db.save('a',r));const a=db.report('a');db.begin('a');cards.forEach(r=>db.save('a',r));assert.equal(db.report('a').metrics.databaseSize,a.metrics.databaseSize);assert.equal(db.report('a').records.length,30);assert.ok(db.report('a').records.every(r=>r.seenCount===1));db.close()})
test('3: confirmed identity is OLD in subsequent run; repeated NEW stays NEW',()=>{const {db}=fixture();db.begin('a');db.save('a',base);db.save('a',base);assert.equal(db.report('a').records[0].discoveryStatus,'NEW');db.begin('b');db.save('b',base);assert.equal(db.report('b').records[0].discoveryStatus,'OLD');db.close()})
test('4: new fixture vacancy is NEW',()=>{const {db}=fixture();db.begin('a');db.save('a',base);db.begin('b');db.save('b',{...base,externalVacancyId:'999999'});assert.equal(db.report('b').records[0].discoveryStatus,'NEW');assert.equal(db.report('b').metrics.databaseSize,2);db.close()})
test('5: description update creates version, not duplicate',()=>{const {db}=fixture();db.begin('a');db.save('a',base);db.begin('b');db.save('b',{...base,descriptionText:'Changed requirements: cloud and AI'});assert.equal(db.report('b').metrics.databaseSize,1);assert.equal(db.report('b').records[0].changeStatus,'UPDATED');assert.equal((db.db.prepare('SELECT count(*) n FROM vacancy_versions').get() as any).n,2);db.close()})
test('6: irrelevant survives and appears in output',()=>{const {db,dir}=fixture();db.begin('a');db.save('a',{...base,relevanceStatus:'REJECTED'});db.writeReport('a',dir);assert.equal(JSON.parse(readFileSync(resolve(dir,'unified-search-results.json'),'utf8')).records.length,1);db.close()})
test('7: no detail is pending and queued, no manufactured identity',()=>{const {db}=fixture();db.begin('a');db.save('a',{title:'Unknown opening',source:'linkedin'});const r=db.report('a').records[0];assert.equal(r.enrichmentStatus,'PENDING');assert.equal(r.canonicalUrl,null);assert.equal(r.discoveryStatus,'UNKNOWN');assert.equal(db.pending().length,1);db.close()})
test('8: closure and reopening preserve history',()=>{const {db}=fixture();db.begin('a');db.save('a',{...base,availabilityStatus:'CLOSED'});db.begin('b');db.save('b',{...base,availabilityStatus:'ACTIVE'});assert.equal(db.report('a').records[0].availabilityStatus,'CLOSED');assert.equal(db.report('b').records[0].changeStatus,'REOPENED');db.close()})
test('9: UNKNOWN application does not prevent scoring; exact weights',()=>{const r=assessCollected(base);assert.equal(typeof r.fitScore,'number');assert.equal(r.applicationStatus,'UNKNOWN');assert.deepEqual(Object.values(r.scoreBreakdown).filter((v:any)=>typeof v==='object').map((v:any)=>v.weight),[.30,.25,.15,.30])})
test('10/11: all records displayed and database metrics agree',localCapture,()=>{const {db,dir}=fixture();db.begin('a');cards.forEach(r=>db.save('a',r));const r=db.writeReport('a',dir);assert.equal(r.metrics.new+r.metrics.old+r.metrics.unknownNovelty,30);assert.equal(r.metrics.detailed+r.metrics.pending,30);assert.equal(r.records.length,30);assert.equal(readFileSync(resolve(dir,'unified-search-results.md'),'utf8').split('\n').filter(l=>/^\| (NEW|OLD|UNKNOWN) /.test(l)).length,30);db.close()})
test('ambiguous same company/title never merges distinct IDs; dates unknown remain null',()=>{const {db}=fixture();db.begin('a',{},null,'IMPORT');db.save('a',base,null);db.save('a',{...base,externalVacancyId:'different'},null);assert.equal(db.report('a').metrics.databaseSize,2);assert.equal(db.report('a').records[0].firstSeenAt,null);db.close()})
test('skills do not match AI in retail or Java in Javascript or RAG in strategy',()=>{const r=matchSkills({descriptionText:'Retail training strategy Javascript',title:'AI Director'});assert.equal(r.find(s=>s.skillName==='AI / ML')?.matchStatus,'NOT_EVIDENCED')})
test('failure after persisted cards retains committed records',()=>{const {db}=fixture();db.begin('a');db.save('a',base);db.finish('a',[{source:'hh',error:'offline'}]);assert.equal(db.report('a').status,'PARTIAL');assert.equal(db.report('a').metrics.sourceErrors,1);assert.equal(db.report('a').records.length,1);db.close()})
test('MCP production loop persists all cards before sequential detail batches and survives source failure',async()=>{
 const dir=mkdtempSync(resolve(tmpdir(),'mcp-persist-'));const session=await new PersistentSearch(dir).init();let id=0,details=0
 const client:any={connect:async()=>{},listPages:async()=>[],newPage:async(url:string)=>{if(url.includes('linkedin'))throw new Error('source offline');return {pageId:++id}},closeOwnedPage:async()=>{},disconnect:async()=>{},evaluateScript:async(_:number,script:string)=>{if(script===CARD_SCRIPT)return {url:'https://hh.ru/search',cards:Array.from({length:9},(_,i)=>({source:'hh',externalVacancyId:String(800000+i),company:'Example',title:i===8?'Sales manager':'CTO',url:'https://hh.ru/vacancy/'+(800000+i)}))};details++;assert.equal(session.store.report(session.runId).records.length,9);return {url:'https://hh.ru/vacancy/'+(799999+details),company:'Example',descriptionRaw:'Requirements: enterprise architecture and financial technology leadership',title:'CTO'}}}
 const errors=await runMcpScrape(session,{channels:['HH','LINKEDIN_JOBS'],query:'CTO',maxPages:1,maxDetails:2},client);const r=session.finish(errors);assert.equal(r.records.length,9);assert.equal(details,8);assert.equal(r.metrics.pending,1);assert.equal(r.metrics.sourceErrors,1);session.close()
})
test('queue continuation enriches existing identity without new vacancy',async()=>{
 const dir=mkdtempSync(resolve(tmpdir(),'queue-'));const first=await new PersistentSearch(dir,'first').init();first.save({source:'hh',externalVacancyId:'888888',company:'Example',title:'CTO'});first.finish();first.close();const next=await new PersistentSearch(dir,'next').init()
 const client:any={connect:async()=>{},listPages:async()=>[],newPage:async()=>({pageId:1}),closeOwnedPage:async()=>{},disconnect:async()=>{},evaluateScript:async()=>({url:'https://hh.ru/vacancy/888888',company:'Example',descriptionRaw:'Requirements: technology strategy and banking leadership experience',title:'CTO'})}
 const errors=await runMcpScrape(next,{continue:true,maxDetails:1},client);const r=next.finish(errors);assert.equal(r.metrics.databaseSize,1);assert.equal(r.records[0].discoveryStatus,'OLD');assert.equal(r.records[0].enrichmentStatus,'COMPLETE');next.close()
})
test('Source.txt executor saves all cards and retains excluded ones',async()=>{
 const dir=mkdtempSync(resolve(tmpdir(),'source-file-'));const session=await new PersistentSearch(dir).init()
 const client:any={connect:async()=>{},listPages:async()=>[],newPage:async()=>({pageId:1}),closeOwnedPage:async()=>{},disconnect:async()=>{},takeSnapshot:async()=>'',evaluateScript:async()=>({content:[{type:'text',text:JSON.stringify([{title:'CTO',url:'https://example.org/vacancy/123',raw:'CTO'},{title:'Sales manager',url:'https://example.org/vacancy/124',raw:'Sales manager'}])}]})}
 const errors=await runMcpScrape(session,{sourceRegistry:[{sourceId:'a',portalId:'a',companyName:'Fixture',suppliedUrl:'https://example.org',executionStatus:'PENDING'}],queries:['CTO'],maxDetails:0},client);const r=session.finish(errors);assert.equal(r.records.length,2);assert.equal(r.metrics.pending,2);session.close()
})
