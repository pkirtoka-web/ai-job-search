/** One rendered batch per MCP call. The caller checkpoints it before requesting another. */
export function linkedInFeedScript(scroll = false): string {
  return String.raw`async () => {
  const all = (root, selector) => [...root.querySelectorAll(selector)]
  const text = node => (node?.innerText ?? '').trim()
  const main = () => document.querySelector('main, [role="main"]') ?? document.body
  const blocked = () => /\/(?:authwall|login|checkpoint|challenge)(?:\/|$)/i.test(location.pathname) ||
    /sign in to linkedin|security verification|проверка безопасности/i.test(document.title) ||
    !!document.querySelector('form[action*="login-submit"], iframe[src*="captcha"]')
  const heading = /^(?:Feed post|Публикация(?: в ленте)?|Запись в ленте)(?:\s+\d+)?$/iu
  const cardSelector = 'article, .feed-shared-update-v2, [data-urn^="urn:li:activity:"], [componentkey^="update-card"]'
  const secondary = '.comments-comment-item, .comments-comments-list, .feed-shared-mini-update-v2, .update-components-mini-update, [data-testid*="comment-item"]'
  function cards() {
    const root = main()
    const headings = all(root, 'h1,h2,h3,h4,[role="heading"]').filter(h => heading.test(text(h)))
    const nodes = new Set(all(root, cardSelector))
    for (const h of headings) {
      let row = h.closest('[role="listitem"], ' + cardSelector)
      if (!row) {
        // Some layouts have only a heading and anonymous wrapper divs.
        row = h
        while (row.parentElement && row.parentElement !== root &&
          !headings.some(other => other !== h && row.parentElement.contains(other))) {
          row = row.parentElement
          if (row.querySelector('a[href*="/in/"],a[href*="/company/"]') && text(row).length > 80) break
        }
      }
      if (row !== h && row !== root) nodes.add(row)
    }
    return [...nodes].filter(row => {
      if (row.closest(secondary)) return false
      for (let p = row.parentElement; p && p !== root; p = p.parentElement) if (nodes.has(p)) return false
      return true
    })
  }

  // LinkedIn can scroll an inner column while the document itself stays still.
  const doc = document.scrollingElement ?? document.documentElement
  function scrollParent(node) {
    for (let p = node; p && p !== doc; p = p.parentElement) {
      if (p.clientHeight && p.scrollHeight > p.clientHeight + 1 &&
        /^(?:auto|scroll|overlay)$/.test(getComputedStyle(p).overflowY)) return p
    }
    return doc
  }
  let rows = cards()
  const pane = scrollParent(rows[0]?.parentElement ?? main())
  const bottom = () => pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 3
  const before = pane.scrollTop
  const advance = ${scroll}
  const outside = el => !rows.some(row => row.contains(el))
  if (advance && !blocked()) {
    if (!bottom()) pane.scrollTop = Math.min(pane.scrollHeight - pane.clientHeight, before + pane.clientHeight)
    else {
      const more = /^(?:Show more posts|Показать (?:ещ[её]|больше) (?:публикаций|записей))$/iu
      const button = all(main(), 'button').find(b => outside(b) && !b.disabled &&
        b.getAttribute('aria-disabled') !== 'true' && b.getClientRects().length &&
        more.test(text(b) || b.getAttribute('aria-label')))
      button?.click()
    }
  }
  if (advance || !rows.length) {
    for (let i = 0; i < 10 && !blocked(); i++) {
      await new Promise(resolve => setTimeout(resolve, 150))
      rows = cards()
      if (rows.length && (!advance || (i >= 1 && !bottom()))) break
    }
  }

  const degree = /(?:^|\s)[•·]\s*(?:1st|2nd|3rd|[123]-?[яй])\+?\s*$/iu
  const date = /^(?:\d+\s*(?:s|m|h|d|w|mo|yr|сек|мин|ч|дн?|нед|мес|г)\.?|just now|только что)(?:\s*[•·]|$)/iu
  const actorAction = /(?: likes this| commented| reposted this| reacted to this| рекомендует| комментирует| нравится| поделил(?:ся|ась))$/iu
  function read(row) {
    const raw = text(row)
    // Preserve the raw card but keep comments and embedded posts out of author/body inference.
    const nested = all(row, secondary + ', ' + cardSelector).filter(n => {
      const child = text(n)
      return child && child !== raw && !heading.test(raw.slice(0, raw.indexOf(child)).trim())
    })
    const ownText = nested.reduce((s, n) => s.replace(text(n), '\n'), raw)
    const lines = ownText.split(/\n+/).map(s => s.trim()).filter(Boolean)
    if (heading.test(lines[0])) lines.shift()
    if (!lines.length || /^(?:Recommended for you|Рекомендуем вам|Рекомендации для вас)$/iu.test(lines[0])) return null
    const owned = el => !nested.some(n => n.contains(el))
    const first = selector => all(row, selector).find(owned)
    const bodyNode = first('.update-components-text, .feed-shared-text, .feed-shared-update-v2__description, [data-test-id*="commentary"], [data-testid="expandable-text-box"]')
    const links = all(row, 'a[href]').filter(a => owned(a) && !bodyNode?.contains(a) &&
      /^https:\/\/(?:[\w-]+\.)*linkedin\.com\//i.test(a.href))
    const profiles = links.filter(a => /linkedin\.com\/(?:in|company|school|showcase)\//i.test(a.href))
    const name = el => text(el).split('\n')[0].replace(degree, '').trim()
    // A user's reaction often precedes the actual author. Match the author line to the profile.
    const badge = lines.slice(0, 9).findIndex(l => degree.test(l))
    const authorLine = badge < 0 ? null : lines[badge].replace(degree, '').trim() || lines[badge - 1]
    const actor = first('.update-components-actor__name, .feed-shared-actor__name, .update-components-actor__title')
    const author = name(actor) || authorLine || name(profiles.find(a => name(a) &&
      lines.some(l => !actorAction.test(l) && l.replace(degree, '').trim() === name(a)))) || null
    const profile = profiles.find(a => name(a) === author || (actor && a.contains(actor)))
    const when = lines.slice(0, 12).findIndex(l => date.test(l))
    const stamp = first('time, .update-components-actor__sub-description, .feed-shared-actor__sub-description')
    const publicationDateRaw = text(stamp) || lines[when]?.split(/[•·]/)[0].trim() || null
    const original = links.find(a => !/[?&](?:commentUrn|replyUrn)=/i.test(a.href) &&
      /linkedin\.com\/(?:feed\/update\/urn:li:(?:activity|share|ugcPost):\d+|posts\/[^/?#]+)/i.test(a.href))
    const urn = [row.getAttribute('data-urn'), row.getAttribute('data-id'), original?.href]
      .map(s => s?.match(/urn:li:(?:activity|share|ugcPost):\d+/)?.[0]).find(Boolean) ?? null

    // innerText includes rendered, CSS-clamped post text. Never expand a social control.
    let start = Math.max(when, badge, lines.indexOf(author)) + 1
    if (/^(?:follow|connect|подписаться|отслеживать|установить контакт)$/iu.test(lines[start])) start++
    const stop = /^(?:…\s*(?:more|ещ[её])|show translation|like|comment|repost|send|показать перевод|нравится|комментировать|отправить|\d+\s+(?:comments?|reposts?))$/iu
    const tail = lines.slice(start)
    const cut = tail.findIndex(l => stop.test(l))
    const fallback = tail.slice(0, cut < 0 ? undefined : cut).join('\n')
      .replace(/(?:\n[\d,.]+\s*)+[\u200b]*$/, '')
    const body = (text(bodyNode) || fallback).replace(/\s*…\s*(?:more|ещ[её])$/iu, '').trim()
    return { text: raw, body, authorFullName: author, authorProfileUrl: profile?.href ?? null,
      originalPostUrl: original?.href ?? null, urn, publicationDateRaw }
  }
  const endLabels = /^(?:You['’]re all caught up|You['’]ve reached the end|You['’]ve seen all posts|No more posts|Вы просмотрели все публикации|Публикаций больше нет)[.!]?$/iu
  const end = all(main(), 'h2,h3,p,[role="status"]').some(el => outside(el) && endLabels.test(text(el)))
  const denied = blocked()
  return {url: location.href, posts: denied ? [] : rows.map(read).filter(Boolean),
    moved: advance && pane.scrollTop !== before, atBottom: bottom(), end, blocked: denied}
}`
}
