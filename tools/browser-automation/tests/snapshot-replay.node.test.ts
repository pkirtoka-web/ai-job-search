import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { applyReportFilters, parseReportFilters, approximatePublication } from '../src/report-dates.ts'
import { VacancyStore } from '../src/vacancy-store.ts'
import { runScrapeCommand } from '../src/command-router.ts'
import { CARD_SCRIPT } from '../src/mcp-scrape.ts'

test('filters intersect by date and novelty, using report timezone and keeping estimates separate',()=>{
 const f=parseReportFilters(['--published','7d','--first-seen','today','--last-seen','2026-12-14..2026-12-14','--novelty','old'],'2026-12-13T22:00:00Z','Europe/Moscow')
 const base={discoveryStatus:'OLD',firstSeenAt:'2026-12-13T22:15:00Z',lastSeenAt:'2026-12-14T04:00:00Z',datePosted:null,datePostedApproximate:'2026-12-12'}
 assert.deepEqual(applyReportFilters([base,{...base,discoveryStatus:'NEW'},{...base,datePostedApproximate:null}],f),[base])
 assert.equal(approximatePublication('2 days ago','2026-12-14T06:23:22Z','Europe/Moscow'),'2026-12-12')
 assert.throws(()=>parseReportFilters(['--published','2026-02-30..2026-03-01'],'2026-12-14','UTC'))
})

const capture=process.env.SCRAPE_REGRESSION_CAPTURE
test('canonical CLI replays December capture into an isolated DB and keeps history/coverage separate',{skip:!capture},()=>{
 const root=mkdtempSync(resolve(tmpdir(),'scrape-acceptance-'))
 const db=new VacancyStore(resolve(root,'job_scraper/vacancies.sqlite'))
 db.begin('previous',{},'2026-12-11T06:00:00Z');db.save('previous',{title:'Chief Technology Officer, Financial Services',company:'CGI',source:'linkedin',externalVacancyId:'4500851506'},'2026-12-11T06:00:00Z');db.finish('previous');db.close()
 for(const id of ['dec14','dec14-again']){
  const run=spawnSync(process.execPath,['--experimental-strip-types',resolve(import.meta.dirname,'../src/command-router.ts'),'scrape','--replay-snapshot',capture!,'--root',root,'--run-id',id],{encoding:'utf8'})
  assert.equal(run.status,0,run.stderr)
  const report=JSON.parse(readFileSync(resolve(root,'unified-search-results.json'),'utf8'))
  const view=JSON.parse(readFileSync(resolve(root,'job_scraper/runs',id+'.view.json'),'utf8'))
  assert.deepEqual([report.records.length,report.metrics.detailed,report.metrics.excluded,report.metrics.unenriched,report.metrics.databaseSize],[30,6,4,20,30])
  assert.deepEqual([view.coverage.LINKEDIN_JOBS.observed,view.coverage.HH.observed,view.coverage.LINKEDIN_POSTS.observed],[25,5,null])
  assert.equal(report.status,'PARTIAL')
  for(const name of ['EXANTE','CON-LINQ'])assert.ok(report.records.some((r:any)=>r.company===name||String(r.sourceEvidence?.snapshotLabel).includes(name)))
  const by=(name:string)=>report.records.find((r:any)=>r.company===name)
  assert.equal(by('CGI').discoveryStatus,'OLD')
  assert.ok(!by('CGI').mandatoryRequirements.join(' ').includes('Show match details'))
  assert.equal(by('Zapp').applicationStatus,'SAVED');assert.equal(by('Zapp').industry,'Retail / E-commerce')
  assert.equal(by('FCM Bank Limited').remotePolicy,'onsite');assert.equal(by('FCM Bank Limited').datePosted,null);assert.equal(by('FCM Bank Limited').datePostedApproximate,'2026-12-12')
  assert.equal(by('CLICKLEAD').applicationReadiness,'NEEDS_REVIEW');assert.equal(by('CLICKLEAD').unverifiedHardRequirements.length,2)
  assert.ok(by('mia').unverifiedHardRequirements.length)
 }
})

test('canonical command preserves cards and reports provider failure, not a zero result',async()=>{
 const root=mkdtempSync(resolve(tmpdir(),'scrape-command-'))
 const fs=await import('node:fs')
 fs.mkdirSync(resolve(root,'job_scraper'))
 fs.writeFileSync(resolve(root,'job_scraper/Source.txt'),'Reference https://hh.ru/article/work_in_hh')
 let id=0;const urls=new Map<number,string>()
 const client:any={connect:async()=>{},disconnect:async()=>{},listPages:async()=>[],closeOwnedPage:async()=>{},
  newPage:async(url:string)=>{if(url.includes('linkedin'))throw new Error('fixture unavailable');urls.set(++id,url);return {pageId:id}},
  navigatePage:async()=>{},
  evaluateScript:async(page:number,script:string)=>script===CARD_SCRIPT?{url:urls.get(page),cards:[{source:'hh',externalVacancyId:'12345',title:'CTO'}]}:{descriptionText:'Software engineering and technology strategy'}
 }
 const report=await runScrapeCommand(['scrape','--novelty','new'],{root,client})
 assert.equal(report.status,'PARTIAL');assert.equal(report.records.length,1);assert.equal(report.filteredCount,1)
 assert.equal(report.coverage.HH.observed,1);assert.equal(report.coverage.LINKEDIN_JOBS.status,'SOURCE_UNAVAILABLE')
 assert.equal(report.coverage.LINKEDIN_JOBS.observed,undefined)
})
