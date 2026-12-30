import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import * as router from '../src/command-router.ts'
import {CareerPortalExecutor,termMatch} from '../src/career-portal-executor.ts'

function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'P0 space '))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 mkdirSync(join(root,'job_scraper'))
 const path=join(root,'job_scraper','Source.txt')
 const set=(extra='')=>writeFileSync(path,'\uFEFFвакансии CTO, CIO\nAlpha https://alpha.test/jobs\n'+extra)
 return {root,path,set}
}
test('S01 S02 S03 S04 S05 S06 default, absolute, dynamic, missing',async t=>{
 const {root,path,set}=fixture(t)
 const plan=(...args)=>router.planScrape(['scrape',...args],root)
 await assert.rejects(async()=>plan(),/SOURCE_FILE_ERROR/)
 set()
 const first=await plan()
 assert.equal(first.sourceEntriesTotal,1)
 for(const file of ['Source.txt','SOURCE.TXT',path]) assert.deepEqual((await plan(file)).plannedSources,first.plannedSources)
 set('Beta https://beta.test/jobs')
 assert.equal((await plan()).eligiblePortals,2)
 set()
 assert.equal((await plan()).eligiblePortals,1)
})
test('S07 S08 narrow',()=>{
 assert.deepEqual(router.routeScrapeArgs(['scrape','hh.ru']).channels,['HH'])
 assert.deepEqual(router.routeScrapeArgs(['scrape','linkedin']).channels,['LINKEDIN_JOBS','LINKEDIN_POSTS','LINKEDIN_FEED'])
})
export function fake(){
 let id=10
 const tabs=new Set([1,2]),closed=[]
 return {tabs,closed,listPages:async()=>[...tabs].map(pageId=>({pageId})),newPage:async()=>{tabs.add(++id);return {pageId:id}},
 navigatePage:async()=>{},closeOwnedPage:async i=>{closed.push(i);tabs.delete(i)},connect:async()=>{},disconnect:async()=>{},
 takeSnapshot:async()=>({}),evaluateScript:async()=>({url:'https://a.test',cards:[]})}
}
const config={url:'https://a.test',sourceId:'a',portalId:'a',companyName:'A',cardSelector:'a'}
test('S10 homepage is insufficient',async()=>{
 const result=await new CareerPortalExecutor(fake(),async()=>{}).execute(config,'r',['CTO','CIO'],0)
 assert.equal(result.status,'LISTING_NOT_FOUND')
})
test('T03 T05 listing and detail cleanup on exceptions',async()=>{
 for(const mode of ['extract','save']){
 const f=fake()
 f.evaluateScript=async()=>{if(mode==='extract')throw Error('extract');return {url:config.url,cards:[{title:'CIO',url:config.url+'/job/1'}]}}
 await new CareerPortalExecutor(f,async()=>{throw Error('save')}).execute(config,'r',['CTO'],1)
 assert.deepEqual([...f.tabs],[1,2])
 }
})
import {BrowserTabManager} from '../src/browser-tab-manager.ts'
function verify(f,m){
 assert.ok(m.peak<=2)
 assert.equal(m.active.size,0)
 assert.equal(m.metrics().unhandledCleanupErrors,0)
 assert.ok(f.closed.every(id=>id>10))
 assert.ok(f.tabs.has(1)&&f.tabs.has(2))
}
test('T01 T02 T09 T10 100 sources and 500 details, concurrent user',async()=>{
 const f=fake(),m=new BrowserTabManager(f,'r')
 await m.start()
 for(let i=0;i<100;i++){
  m.sourceId=String(i)
  try{
   await m.listing('https://a.test')
   f.tabs.add(3)
   for(let n=0;n<5;n++)await m.detail('https://b.test',async()=>assert.equal(m.active.size,2))
  }finally{await m.cleanup()}
  verify(f,m)
 }
 assert.equal(m.closed,600)
 assert.ok(f.tabs.has(3))
})
for(const mode of ['T03 extraction','T04 timeout','T05 persistence','T06 CAPTCHA','T06 ACCESS_DENIED','T07 cancel','T08 retry']){
 test(mode,async()=>{
  const f=fake(),m=new BrowserTabManager(f,'r')
  await m.start()
  f.callTool=true
  await m.listing(config.url)
  if(mode.includes('timeout'))f.navigatePage=async()=>{throw Error(mode)}
  if(mode.includes('retry')){
   const close=f.closeOwnedPage
   f.closeOwnedPage=async id=>{f.closeOwnedPage=close;throw Error('transient')}
  }
  try{
   await assert.rejects(m.detail(config.url,async()=>{
    if(mode.includes('cancel')){m.cancelled=true;m.check()}
    throw Error(mode)
   }))
  }finally{await m.cleanup()}
  verify(f,m)
 })
}
test('MCP loss prevents further creation',async()=>{
 const f=fake(),m=new BrowserTabManager(f,'r')
 await m.start()
 await m.listing(config.url)
 f.listPages=async()=>{throw Error('lost')}
 await assert.rejects(m.cleanup(),/CLEANUP_UNVERIFIED/)
 await assert.rejects(m.open(config.url,'detail'),/CLEANUP_UNVERIFIED/)
 assert.equal(m.metrics().cleanupStatus,'CLEANUP_UNVERIFIED')
})
test('S09 S11 S12 portal isolation, native queries and pagination',async t=>{
 const f=fake(),calls=[],saved=[]
 let q=''
 f.evaluateScript=async(id,script)=>{
  if(id===11)throw Error('ACCESS_DENIED')
  const [,action,term]=script.match(/\)\("(\w+)","([^"]*)",/)??[]
  if(action==='query'){q=term;calls.push(q)}
  return {url:config.url,input:true,value:q,next:action==='query',cards:q?[{title:q,url:config.url+'/'+q+'/'+action}]:[],count:2}
 }
 const exec=new CareerPortalExecutor(f,async cards=>saved.push(...cards))
 assert.equal((await exec.execute(config,'r',['CTO'],0)).status,'ACCESS_DENIED')
 const a=await exec.execute(config,'r',['CTO','CIO'],0,2)
 assert.deepEqual(calls,['CTO','CIO'])
 assert.equal(a.status,'SEARCHED_WITH_RESULTS')
 assert.equal(saved.length,4)
 q=''
 assert.equal((await exec.execute(config,'r',['CTO'],0,1)).status,'PARTIAL_SEARCH')
 assert.equal(f.tabs.size,2)
})
test('S06 malformed bytes are never routed to default channels',async t=>{
 const {path,root}=fixture(t)
 writeFileSync(path,Buffer.from([255,254,255]))
 await assert.rejects(router.planScrape(['scrape'],root),e=>e.message.includes('SOURCE_FILE_ERROR')&&e.message.includes(path))
})
test('S09 real router persists independent source results after failure',async t=>{
 const {root,set}=fixture(t)
 set('Beta https://beta.test/jobs\nchannels: HH\nmaxDetails: 0')
 const f=fake()
 f.evaluateScript=async(id,script)=>{
  if(id===12)throw Error('CAPTCHA')
  if(id===13)return {url:'https://beta.test/jobs',cards:[{title:'CIO',url:'https://beta.test/jobs/1'}],count:1}
  return {url:'https://hh.ru/search/vacancy',cards:[],explicitEmpty:true}
 }
 const report=await router.runScrapeCommand(['scrape'],{root,client:f})
 assert.equal(report.records.length,1)
 assert.equal(report.records[0].sourceId, 'source-entry-003')
 assert.equal(report.records[0].shortlistStatus,'NEEDS_REVIEW')
 assert.deepEqual([...f.tabs],[1,2])
 const {readFileSync}=await import('node:fs')
 const dir=join(root,'job_scraper/runs',report.runId)
 const results=JSON.parse(readFileSync(join(dir,'source-execution-results.json'),'utf8'))
 assert.deepEqual(results.executions.slice(0,2).map(r=>r.executionStatus),['CAPTCHA','SEARCHED_WITH_RESULTS'])
 const {verify}=await import('../src/verify-scrape.ts')
 results.executions[1].executionStatus='SEARCHED_NO_MATCH'
 writeFileSync(join(dir,'source-execution-results.json'),JSON.stringify(results))
 const bad=await verify(root,report.runId)
 assert.equal(bad.status,'FAIL')
 assert.ok(bad.issues.some(s=>s.startsWith('unproven empty')))
})
test('resume repeats interrupted portal only, same run and database',async t=>{
 const {root,set}=fixture(t)
 set('Beta https://beta.test/jobs\nchannels: HH\nmaxDetails: 0')
 const f=fake()
 let interrupted=false
 f.evaluateScript=async id=>{
  if(id===12&&!interrupted){interrupted=true;process.emit('SIGINT')}
  return {url:config.url,cards:[],empty:'No open jobs',explicitEmpty:true,title:'Jobs'}
 }
 const first=await router.runScrapeCommand(['scrape'],{root,client:f})
 assert.equal(first.status,'PARTIAL')
 const result=await router.runScrapeCommand(['scrape','continue'],{root,client:f})
 assert.equal(result.runId,first.runId)
 assert.equal(f.closed.length,4)
 assert.equal(f.tabs.size,2)
})
test('timeout after remote creation recovers only the marked page',async()=>{
 const f=fake(),m=new BrowserTabManager(f,'r')
 f.callTool=true
 await m.start()
 f.newPage=async marker=>{
  f.listPages=async()=>({content:[{text:'1: user\n2: user\n'+(f.tabs.has(11)?'11: '+marker:'')}]})
  f.tabs.add(11)
  throw Error('timeout')
 }
 await assert.rejects(m.listing(config.url),/timeout/)
 verify(f,m)
 assert.deepEqual(f.closed,[11])
})
test('catalog abbreviations match tokens, not substrings',()=>{
 assert.equal(termMatch('Art Director','CTO'),false)
 assert.equal(termMatch('Руководитель ИТ (CTO)','cto'),true)
 assert.equal(termMatch('Head of Engineering, Payments','Head of Engineering'),true)
})
