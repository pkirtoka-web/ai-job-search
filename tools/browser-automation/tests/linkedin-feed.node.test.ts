import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { runMcpScrape } from '../src/mcp-scrape.ts'
import { PersistentSearch } from '../src/persistent-search.ts'

const feedUrl = 'https://www.linkedin.com/feed/'
const post = {
  text: 'Example Writer\n• 2nd\nCTO | Executive Search\n1h\nReflections on team culture.',
  body: 'Reflections on team culture.',
  authorFullName: 'Example Writer',
}
const hiring = {
  text: 'Мария Примерова-Тестова\n• 2nd\n10h\nОткрыта вакансия СТО! Ищу руководителя банковского ИТ.',
  body: 'Открыта вакансия СТО! Ищу руководителя банковского ИТ.',
  authorFullName: 'Мария Примерова-Тестова',
  originalPostUrl: 'https://www.linkedin.com/feed/update/urn:li:activity:1234567890123456789',
}
type Frame = {
  posts: (typeof post | typeof hiring)[]
  moved: boolean
  atBottom: boolean
  end?: boolean
}

async function collect(t: TestContext, frame: (index: number) => Frame, maxFeedScrolls?: number) {
  const root = mkdtempSync(join(tmpdir(), 'linkedin-feed-'))
  const session = new PersistentSearch(root)
  t.after(() => {
    session.close()
    rmSync(root, { recursive: true, force: true })
  })
  await session.init()
  const opened: string[] = []
  const closed: number[] = []
  const storedBeforeRead: number[] = []
  const client = {
    connect: async () => {},
    listPages: async () => [],
    newPage: async (url: string) => {
      opened.push(url)
      return { pageId: 42 }
    },
    evaluateScript: async (pageId: number) => {
      assert.equal(pageId, 42)
      const index = storedBeforeRead.length
      storedBeforeRead.push(session.store.report(session.runId).leads.length)
      return { url: feedUrl, ...frame(index) }
    },
    closeOwnedPage: async (id: number) => { closed.push(id) },
    disconnect: async () => {},
  }
  const errors = await runMcpScrape(session, {
    channels: ['LINKEDIN_FEED'],
    ...(maxFeedScrolls === undefined ? {} : { maxFeedScrolls }),
  }, client as unknown as Parameters<typeof runMcpScrape>[2])
  const report = session.finish(errors)
  assert.deepEqual(opened, [feedUrl])
  assert.deepEqual(closed, [42])
  assert.deepEqual(report.records, [])
  assert.deepEqual(report.dailyList, [])
  const coverage = report.coverage.LINKEDIN_FEED
  return { report, coverage, storedBeforeRead }
}

test('a later Russian CTO post survives repeated moving screens and overlapping batches', async t => {
  const { report, coverage, storedBeforeRead } = await collect(t, index => ({
    posts: index < 5 ? [post] : [post, hiring],
    moved: index > 0,
    atBottom: false,
  }), 6)
  assert.deepEqual(storedBeforeRead, [0, 1, 1, 1, 1, 1, 2])
  assert.equal(coverage.scrolls, 6)
  assert.equal(coverage.status, 'BOUNDED')
  assert.ok(coverage.stopReason)
  assert.equal(coverage.observed, 2)
  assert.equal(report.leads.length, 2)
  const lead = report.leads.find(p => p.hiringSignal)
  assert.equal(lead?.authorFullName, hiring.authorFullName)
  assert.equal(lead.originalPostUrl, hiring.originalPostUrl)
  assert.equal(lead.verificationStatus, 'UNVERIFIED')
  assert.equal(report.leads.find(p => p.authorFullName === post.authorFullName)?.hiringSignal, false)
})

test('the default budget reaches the fiftieth scroll without requiring fifty new posts', async t => {
  const { report, coverage, storedBeforeRead } = await collect(t, index => ({
    posts: index === 50 ? [hiring] : [post],
    moved: index > 0,
    atBottom: false,
  }))
  assert.equal(storedBeforeRead.length, 51)
  assert.equal(coverage.scrolls, 50)
  assert.equal(coverage.observed, 2)
  assert.equal(report.leads.length, 2)
})

test('late arrivals at a stationary bottom reset the three-pass stop counter', async t => {
  const { coverage, storedBeforeRead } = await collect(t, index => ({
    posts: index < 3 ? [post] : [hiring],
    moved: false,
    atBottom: true,
  }), 12)
  assert.deepEqual(storedBeforeRead, [0, 1, 1, 1, 2, 2, 2])
  assert.equal(coverage.scrolls, 6)
  assert.equal(coverage.observed, 2)
  assert.ok(coverage.stopReason)
})

test('an explicit end still saves the last batch', async t => {
  const { coverage, storedBeforeRead } = await collect(t, index => ({
    posts: index ? [hiring] : [post],
    moved: index > 0,
    atBottom: index > 0,
    end: index > 0,
  }), 12)
  assert.deepEqual(storedBeforeRead, [0, 1])
  assert.equal(coverage.status, 'BOUNDED')
  assert.equal(coverage.observed, 2)
})

test('a failed scroll keeps already committed leads and records partial coverage', async t => {
  const { report, coverage, storedBeforeRead } = await collect(t, index => {
    if (index > 0) throw new Error('fixture scroll timeout')
    return { posts: [post], moved: false, atBottom: false }
  }, 5)
  assert.equal(storedBeforeRead[1], 1)
  assert.equal(report.status, 'PARTIAL')
  assert.equal(coverage.status, 'PARTIAL')
  assert.equal(coverage.observed, 1)
  assert.ok(coverage.stopReason)
  assert.equal(report.leads.length, 1)
  assert.equal(report.leads[0].text, post.text)
  assert.ok(report.errors.some((error: { channel: string }) => error.channel === 'LINKEDIN_FEED'))
})

test('empty feed markup without an explicit result cannot establish zero posts', async t => {
  const { report, coverage } = await collect(t, () => ({
    posts: [], moved: false, atBottom: true,
  }), 4)
  assert.equal(report.status, 'PARTIAL')
  assert.equal(coverage.status, 'SOURCE_UNAVAILABLE')
  assert.equal(coverage.observed, null)
  assert.ok(coverage.stopReason)
  assert.deepEqual(report.leads, [])
})
