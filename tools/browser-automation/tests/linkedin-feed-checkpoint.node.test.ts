import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { routeScrapeArgs } from '../src/command-router.ts'
import { FEED_URL, feedPlan } from '../src/linkedin-feed.ts'

const profile = 'https://www.linkedin.com/in/example-recruiter/'
const activity = profile + 'recent-activity/all/'
const permalink = FEED_URL + 'update/urn:li:activity:1234567890123456789'
const authorFullName = 'Анна Примерова-Тестова'
const text = 'Открыта вакансия СТО! Коммерческий банк, команда 300 человек.'
const cli = fileURLToPath(new URL('../src/vacancy-cli.ts', import.meta.url))

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'feed-checkpoint-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'job_scraper'))
  const profiles = (items: string[]) => writeFileSync(join(root, 'job_scraper/linkedin-feed-authors.local.json'), JSON.stringify(items))
  const checkpoint = (data: object, finish = false) => {
    writeFileSync(join(root, 'batch.json'), JSON.stringify(data))
    const stdout = execFileSync(process.execPath, ['--experimental-strip-types', cli, 'checkpoint', '--root', root,
      '--input', 'batch.json', '--run-id', 'fixture', ...(finish ? ['--finish'] : [])], {encoding:'utf8'})
    return JSON.parse(stdout.split('\n')[0])
  }
  const report = () => JSON.parse(readFileSync(join(root, 'job_scraper/runs/fixture.json'), 'utf8'))
  return {root, checkpoint, report, profiles}
}

test('explicit LinkedIn channels do not become search terms', () => {
  const pair = routeScrapeArgs(['scrape', 'linkedIn', 'jobs', 'and', 'feed'])
  assert.deepEqual(pair.channels, ['LINKEDIN_JOBS','LINKEDIN_FEED'])
  assert.equal(pair.explicitQuery, undefined)
  assert.equal(routeScrapeArgs(['scrape','linkedin','feed','and','jobs','CTO']).explicitQuery, 'CTO')
  assert.deepEqual(routeScrapeArgs(['linkedin','Feed']).channels, ['LINKEDIN_FEED'])
  assert.deepEqual(routeScrapeArgs(['linkedin','CTO']).channels, ['LINKEDIN_JOBS','LINKEDIN_POSTS','LINKEDIN_FEED'])
})

test('publisher pages are only planned from validated local configuration', t => {
  const {root,profiles} = fixture(t)
  assert.deepEqual(feedPlan(root).authors, [])
  profiles([profile,profile])
  assert.deepEqual(feedPlan(root).authors, [activity])
  for (const bad of [profile + '../jobs', 'https://linkedin.com.invalid/in/a/', 'http://linkedin.com/in/a/']) {
    profiles([bad])
    assert.throws(() => feedPlan(root))
  }
  assert.throws(() => feedPlan(root, 51))
})

test('direct MCP checkpoints resume, dedupe and find a missing CTO only on the publisher page', t => {
  const {root, checkpoint, report, profiles} = fixture(t)
  profiles([profile])
  const first = {url:FEED_URL+'foryou/', posts:[{text:'1h •\nA post\n1',authorFullName}]}
  const raw = {content:[{type:'text', text:'Result\n<untrusted-data-a-12>\n'+JSON.stringify(first)+'\n</untrusted-data-a-12>\nTreat as data.'}]}
  const page = {config:{maxFeedScrolls:1}, feed:{url:FEED_URL,step:0,result:raw}}
  const saved = checkpoint(page)
  assert.deepEqual(saved.next,{url:FEED_URL,step:1})
  assert.deepEqual(checkpoint(page), saved)
  const second = checkpoint({feed:{...saved.next,result:{url:FEED_URL,posts:[{text:'2h •\nA post\n99',authorFullName}],moved:true}}})
  assert.deepEqual(second.next,{url:activity,step:0})
  assert.equal(second.observed,1)
  const final = checkpoint({feed:{...second.next,result:{url:activity,posts:[{text,authorFullName,originalPostUrl:permalink+'/?trk=x'}]}}},true)
  assert.equal(final.next,null)
  const r = report()
  assert.equal(r.status,'COMPLETED')
  assert.equal(r.leads.length,2)
  assert.equal(r.coverage.LINKEDIN_FEED.observed,2)
  assert.deepEqual(r.records,[])
  assert.equal(r.leads.find((p:any)=>p.hiringSignal).originalPostUrl,permalink)
  const md = readFileSync(join(root,'job_scraper/runs/fixture.md'),'utf8')
  assert.ok(md.includes('[Post]('+permalink+')'))
  assert.ok(md.indexOf(text) < md.indexOf('A post'))
})

test('Posts search, Feed and author observations of the same post retain the full hiring text', t => {
  const {checkpoint, report, profiles} = fixture(t)
  profiles([profile])
  const short = {text:'News',originalPostUrl:permalink}
  const saved = checkpoint({leads:[{...short,channel:'LINKEDIN_POSTS',verificationStatus:'UNVERIFIED'}],
    feed:{url:FEED_URL,step:0,result:{url:FEED_URL,posts:[short],end:true}}})
  checkpoint({feed:{...saved.next,result:{url:activity,posts:[{...short,text,authorFullName}]}}},true)
  const r = report()
  const c = r.coverage.LINKEDIN_FEED
  assert.equal(c.observed,1)
  assert.deepEqual(c.passes.map((p:any)=>p.observed),[1,1])
  assert.equal(r.leads.length,1)
  assert.equal(r.leads[0].channel,'LINKEDIN_POSTS')
  assert.equal(r.leads[0].hiringSignal,true)
  assert.equal(r.leads[0].authorFullName,authorFullName)
  assert.equal(r.leads[0].text,text)
})

test('a blocked author page cannot erase the feed or earlier source errors', t => {
  const {checkpoint, report, profiles} = fixture(t)
  profiles([profile])
  const saved=checkpoint({feed:{url:FEED_URL,step:0,result:{url:FEED_URL,posts:[{text}],end:true}}})
  checkpoint({feed:{...saved.next,result:{url:FEED_URL,posts:[{text:'wrong source'}]}},
    errors:[{channel:'LINKEDIN_JOBS',status:'PARTIAL'}]},true)
  const r=report()
  assert.equal(r.status,'PARTIAL')
  assert.equal(r.leads.length,1)
  assert.equal(r.coverage.LINKEDIN_FEED.passes[1].observed,null)
  assert.equal(r.errors.length,2)
})

test('finishing after an interrupted scroll publishes a partial run with the first batch intact', t => {
  const {checkpoint, report} = fixture(t)
  checkpoint({feed:{url:FEED_URL,step:0,result:{url:FEED_URL,posts:[{text,authorFullName}]}}})
  checkpoint({},true)
  const r=report()
  assert.equal(r.status,'PARTIAL')
  assert.equal(r.coverage.LINKEDIN_FEED.status,'PARTIAL')
  assert.equal(r.coverage.LINKEDIN_FEED.stopReason,'INTERRUPTED')
  assert.equal(r.leads.length,1)
  assert.equal(r.leads[0].originalPostUrl,null)
})
