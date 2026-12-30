import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { PersistentSearch } from './persistent-search.ts'
import { decodeEvidence } from './vacancy-import.ts'
import { hash, type VacancyStore } from './vacancy-store.ts'

export const FEED_URL = 'https://www.linkedin.com/feed/'
const CHANNEL = 'LINKEDIN_FEED'
const MAX_SCROLLS = 50
const STALL_LIMIT = 3

// Only explicitly selected local publishers. Never navigate to URLs supplied by a post.
export function feedPlan(root: string, maxFeedScrolls = MAX_SCROLLS) {
  if (!Number.isInteger(maxFeedScrolls) || maxFeedScrolls < 0 || maxFeedScrolls > MAX_SCROLLS)
    throw new Error('maxFeedScrolls must be an integer from 0 to 50')
  const file = resolve(root, 'job_scraper/linkedin-feed-authors.local.json')
  const profiles: unknown = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []
  if (!Array.isArray(profiles) || profiles.length > 5) throw new Error('Expected at most five LinkedIn author profiles')
  const authors = profiles.map(raw => {
    const slug = typeof raw === 'string' && raw.match(/^https:\/\/(?:www\.)?linkedin\.com\/in\/([\w-]+)\/?$/i)?.[1]
    if (!slug) throw new Error('Expected a LinkedIn /in/ profile URL in linkedin-feed-authors.local.json')
    return 'https://www.linkedin.com/in/' + slug + '/recent-activity/all/'
  })
  return { url: FEED_URL, maxFeedScrolls, authors: [...new Set(authors)] }
}

type Post = {
  text: string
  body?: string
  originalPostUrl?: string | null
  authorProfileUrl?: string | null
  authorFullName?: string | null
  urn?: string | null
  publicationDateRaw?: string | null
  channel?: string
  hiringSignal?: boolean
  feedSources?: string[]
}
function postUrl(raw: unknown) {
  if (typeof raw !== 'string') return null
  try {
    const u = new URL(raw)
    if (!/^https:\/\/(?:www\.)?linkedin\.com$/i.test(u.origin) || !/^\/(?:feed\/update\/urn:li:(?:activity|share|ugcPost):\d+|posts\/[^/]+)\/?$/i.test(u.pathname)) return null
    return 'https://www.linkedin.com' + u.pathname.replace(/\/$/, '')
  } catch { return null }
}

function bodyText(post: Post) {
  if (post.body?.trim()) return post.body.trim().replace(/(?:\n[\d,.]+\s*)+[\u200b]*$/, '').trim()
  const lines = post.text.split(/\n/).map(s => s.trim()).filter(Boolean)
  const time = lines.findIndex(l => /^(?:\d+\s*(?:[mhdwy]|mo|мин|ч|дн|нед)\.?)\s*•/i.test(l))
  if (time >= 0) lines.splice(0, time + 1)
  return lines.join('\n').replace(/^(?:Follow|Connect|Подписаться)\n/i, '')
    .split(/\n(?:Show translation|Показать перевод|Like|Нравится)\s*(?:\n|$)/i)[0]
    .replace(/(?:\n[\d,.]+\s*)+[\u200b]*$/, '').trim()
}

export function feedLead(post: Post, url: string) {
  const author = post.authorFullName?.trim() || null
  const originalPostUrl = postUrl(post.originalPostUrl)
  const body = bodyText(post)
  // Triage only the publication itself. Recruiter headlines and reactions are not vacancies.
  const hiringSignal = /(?:ваканси[яиюей]|ищ(?:у|ем)\s+.{0,50}(?:руководител|директор|разработчик|архитектор|[сc][тt][оo]|[сc]io)|открыт[аы]?\s+(?:позици|поиск)|\b(?:hiring|vacanc(?:y|ies)|open (?:role|position)s?|looking for (?:an? )?(?:cto|cio|head of|director|vp))\b)/iu.test(body)
  return { ...post, body, authorFullName: author, originalPostUrl,
    source: 'linkedin', channel: CHANNEL, sourceUrl: url, sourceEvidence: url,
    sourceIdentificationStatus: originalPostUrl ? 'IDENTIFIED_URL' : author ? 'IDENTIFIED_AUTHOR_ONLY' : 'UNVERIFIED',
    verificationStatus: 'UNVERIFIED', hiringSignal }
}

function postIdentity(p: Post) {
  const link = postUrl(p.originalPostUrl)
  const activity = link?.match(/(?:activity[:-])(\d+)/i)?.[1]
  const urn = p.urn?.match(/^urn:li:(activity|share|ugcPost):(\d+)$/i)?.[0]
  const id = activity ? 'urn:li:activity:' + activity : link?.match(/urn:li:[^/]+$/)?.[0] ?? link ?? urn
  const author = p.authorFullName || p.authorProfileUrl || ''
  const body = bodyText(p).replace(/\s*(?:…|\.\.\.)\s*(?:more|ещё|еще)$/i, '').replace(/\s+/g, ' ').trim()
  return { id, fallback: hash([author.normalize('NFKC').toLowerCase(), body]) }
}

// A DOM window overlaps its neighbours. Ignore changing age, counters and tracking
// parameters. Prefer a real permalink when it appears on a later observation.
function persistPosts(store: VacancyStore, run: string, source: string, url: string, posts: Post[]) {
  const rows = store.db.prepare("SELECT leadId,payload FROM opportunity_leads WHERE runId=? AND json_extract(payload,'$.channel') IN ('LINKEDIN_FEED','LINKEDIN_POSTS')").all(run)
  const byId = new Map<string, { key: string, post: Post }>()
  const byBody = new Map<string, { key: string, post: Post }>()
  function index(key: string, post: Post) {
    const { id, fallback } = postIdentity(post)
    if (id) byId.set(id, { key, post })
    byBody.set(fallback, { key, post })
  }
  const seen = new Set<string>()
  const inPass = new Set<string>()
  for (const row of rows) {
    const key = String(row.leadId)
    const post: Post = JSON.parse(String(row.payload))
    index(key, post)
    if (post.feedSources?.length) seen.add(key)
    if (post.feedSources?.includes(source)) inPass.add(key)
  }
  const before = inPass.size
  for (const post of posts) {
    const lead = { ...feedLead(post, url), feedSources: [source] }
    const { id, fallback } = postIdentity(lead)
    const previous = (id && byId.get(id)) || byBody.get(fallback)
    const priorId = previous && postIdentity(previous.post).id
    if (previous && (!priorId || !id || priorId === id)) {
      const { key, post: old } = previous
      const sources = old.feedSources ?? []
      // Preserve first discovery, including Posts Search, and upgrade a truncated card.
      const richer = !old.body || lead.body.length > old.body.length || (lead.hiringSignal && !old.hiringSignal)
      if (richer || !sources.includes(source) || (!old.originalPostUrl && lead.originalPostUrl)
          || (!old.authorFullName && lead.authorFullName) || (!old.authorProfileUrl && lead.authorProfileUrl)) {
        const originalPostUrl = old.originalPostUrl || lead.originalPostUrl
        const authorFullName = old.authorFullName || lead.authorFullName
        const updated = {
          ...old, originalPostUrl, authorFullName,
          authorProfileUrl: old.authorProfileUrl || lead.authorProfileUrl,
          ...(richer ? { text: lead.text, body: lead.body } : {}),
          hiringSignal: Boolean(old.hiringSignal || lead.hiringSignal),
          sourceIdentificationStatus: originalPostUrl ? 'IDENTIFIED_URL' : authorFullName ? 'IDENTIFIED_AUTHOR_ONLY' : 'UNVERIFIED',
          feedSources: [...new Set([...sources, source])],
        }
        store.db.prepare('UPDATE opportunity_leads SET payload=? WHERE runId=? AND leadId=?').run(JSON.stringify(updated), run, key)
        index(key, updated)
      }
      inPass.add(key)
      seen.add(key)
      continue
    }
    const key = store.lead(run, lead)
    index(key, lead)
    inPass.add(key)
    seen.add(key)
  }
  return { added: inPass.size - before, inPass: inPass.size, unique: seen.size }
}

type Pass = {
  url: string
  pages: number
  scrolls: number
  observed: number | null
  stalled: number
  status: 'RUNNING' | 'BOUNDED' | 'PARTIAL' | 'SOURCE_UNAVAILABLE'
  stopReason: string | null
  error?: string
}
type FeedPlan = ReturnType<typeof feedPlan>
export type FeedStep = { url: string, step: number }
export type FeedBatch = FeedStep & { result?: unknown, error?: string }
type Coverage = Pass & { passes: Pass[], maxFeedScrolls: number, next: FeedStep | null }

export function readFeedCoverage(session: PersistentSearch): Coverage | undefined {
  const row = session.store.db.prepare('SELECT config FROM search_runs WHERE runId=?').get(session.runId)
  return JSON.parse(String(row?.config ?? '{}')).coverage?.[CHANNEL]
}

function matchesPage(expected: string, url: string) {
  try {
    const actual = new URL(url)
    if (!/^https:\/\/(?:www\.)?linkedin\.com$/i.test(actual.origin)) return false
    return expected === FEED_URL ? /^\/feed(?:\/(?:foryou|following))?\/?$/.test(actual.pathname)
      : actual.pathname.replace(/\/?$/, '/') === new URL(expected).pathname
  } catch { return false }
}

// Both direct MCP checkpoints and the router use the same durable state. A new
// page is requested only after the last batch and its coverage have been saved.
export function saveFeedBatch(session: PersistentSearch, plan: FeedPlan, batch: FeedBatch): Coverage {
  const previous = readFeedCoverage(session)
  const passes: Pass[] = previous?.passes ?? [plan.url, ...plan.authors].map(url =>
    ({ url, pages: 0, scrolls: 0, observed: null, stalled: 0, status: 'RUNNING', stopReason: null }))
  const pass = passes.find(p => p.url === batch.url)
  let observed = previous?.observed ?? null
  if (!pass || !Number.isInteger(batch.step) || batch.step < 0) throw new Error('Invalid Feed source or step')
  if (previous && (batch.step < pass.pages || pass.stopReason)) return previous
  if (pass !== passes.find(p => !p.stopReason) || batch.step !== pass.pages) throw new Error('Out-of-order Feed checkpoint')
  const data = decodeEvidence(batch.result)
  const maxFeedScrolls = previous?.maxFeedScrolls ?? plan.maxFeedScrolls
  const failed = batch.error || (data?.blocked || !Array.isArray(data?.posts) || !matchesPage(pass.url, data.url)
    ? 'Blocked, redirected or invalid LinkedIn Feed response' : null)
  if (failed) {
    pass.status = pass.observed ? 'PARTIAL' : 'SOURCE_UNAVAILABLE'
    pass.stopReason = 'SOURCE_UNAVAILABLE'
    pass.error = failed
  } else {
    const posts = data.posts.filter((p: Post) => typeof p?.text === 'string' && p.text.trim())
    const { added, inPass, unique } = persistPosts(session.store, session.runId, batch.url, data.url, posts)
    pass.pages++
    pass.scrolls = batch.step
    if (posts.length) {
      pass.observed = inPass
      observed = unique
    }
    pass.stalled = batch.step > 0 && !added && !data.moved ? pass.stalled + 1 : 0
    if (pass.url !== FEED_URL) pass.stopReason = 'AUTHOR_PAGE'
    else if (data.end) pass.stopReason = 'END_OF_FEED'
    else if (pass.stalled >= STALL_LIMIT) pass.stopReason = data.atBottom ? 'NO_MORE_PROGRESS' : 'STALLED'
    else if (pass.scrolls >= maxFeedScrolls) pass.stopReason = 'SCROLL_LIMIT'
    if (pass.stopReason) {
      pass.status = pass.observed == null ? 'SOURCE_UNAVAILABLE' : 'BOUNDED'
      if (pass.observed == null) pass.error = 'No identifiable publication cards'
      else if (pass.stopReason === 'STALLED' || (!posts.length && !data.end)) {
        pass.status = 'PARTIAL'
        pass.error = 'Feed stopped responding after earlier observations'
      }
    }
  }
  const pending = passes.find(p => !p.stopReason)
  const errors = passes.filter(p => p.error)
  const coverage: Coverage = {
    ...passes[0], passes, maxFeedScrolls, observed,
    pages: passes.reduce((n,p) => n + p.pages, 0),
    next: pending ? { url: pending.url, step: pending.pages } : null,
    status: pending ? 'RUNNING' : !errors.length ? 'BOUNDED' : observed == null ? 'SOURCE_UNAVAILABLE' : 'PARTIAL',
  }
  session.store.sourceCoverage(session.runId, CHANNEL, coverage)
  return coverage
}

export function feedFailure(coverage?: Coverage) {
  if (!coverage?.passes || coverage.status === 'BOUNDED') return
  return { channel: CHANNEL, status: coverage.observed == null ? 'SOURCE_UNAVAILABLE' : 'PARTIAL',
    error: coverage.next ? 'Feed collection interrupted before the last checkpoint' :
      coverage.passes.filter(p => p.error).map(p => p.error).join(', ') }
}

// A caller can still publish a partial run after losing the connected tab.
export function finishFeed(session: PersistentSearch) {
  const coverage = readFeedCoverage(session)
  const failure = feedFailure(coverage)
  if (failure && coverage?.next) {
    for (const pass of coverage.passes) {
      if (pass.status !== 'RUNNING') continue
      pass.status = pass.observed == null ? 'SOURCE_UNAVAILABLE' : 'PARTIAL'
      pass.stopReason = 'INTERRUPTED'
      pass.error = failure.error
    }
    session.store.sourceCoverage(session.runId, CHANNEL, {
      ...coverage, next: null, status: failure.status, stopReason: 'INTERRUPTED', error: failure.error,
    })
  }
  return failure
}
