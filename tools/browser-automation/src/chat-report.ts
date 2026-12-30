type Item = {
  [key:string]:any
  canonicalUrl?: string
  company?: string
  originalTitle?: string
  location?: string
  discoveryStatus?: string
  applicationStatus?: string
  fitScore?: number | null
  enrichmentStatus?: string
}
const inline = (value: string | undefined, fallback: string) =>
  (value || fallback).replace(/\s+/g, ' ').trim().replace(/[\\`*_\[\]<>#|]/g, '\\$&')
const formatUrl = (value: string | undefined) => {
  try {
    const url = new URL(value ?? '')
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href.replace(/[()]/g, c => c === '(' ? '%28' : '%29') : null
  } catch { return null }
}

export function renderDailyChat(items: readonly Item[], pageSize = 10, heading = "ИТ-вакансии"): string[] {
  if (!Number.isInteger(pageSize) || pageSize < 1) throw new Error('Invalid chat page size')
  if (!items.length) return ['В ИТ-списке нет строк. Это не подтверждает, что источники вернули ноль вакансий.']
  const pageCount = Math.ceil(items.length / pageSize)
  return Array.from({length:pageCount}, (_,page) => {
    const start = page * pageSize
    const rows = items.slice(start, start + pageSize).map((row, i) => {
      const title = inline(row.originalTitle, 'Должность не указана')
      const company = inline(row.company, 'Компания не указана')
      const location = inline(row.location, 'Локация не указана')
      const url = formatUrl(row.canonicalUrl)
      const catalog=formatUrl(row.sourceListingUrl)
      const role = url ? `[${title}](${url})` : `${title} (прямая ссылка не извлечена)${catalog?' [Каталог]('+catalog+')':''}`
      const fit = typeof row.fitScore === 'number' && Number.isFinite(row.fitScore) ? `${row.fitScore}/100` : 'без оценки'
      const novelty = row.discoveryStatus === 'NEW' ? 'новая для базы' : row.discoveryStatus === 'OLD' ? 'ранее известная' : 'новизна неизвестна'
      const enrichment = row.enrichmentStatus === 'PENDING' ? ' · детали не проверены' : ''
      const show=(v:any)=>inline(Array.isArray(v)?v.slice(0,4).join(' • '):typeof v==='string'?v:'','нет данных')
      const extra=[
        [show(row.sourceName),show(row.sourceDomain),row.directUrlStatus,show(row.remotePolicy)].filter(Boolean).join(' · '),
        show(row.descriptionSummary), 'Обязанности — '+show(row.responsibilities), 'Требования — '+show(row.requirements),
        'Стек — '+show(row.technologyStack), 'Совпадают — '+show(row.matchedSkills), 'Не подтверждены у кандидата — '+show(row.missingSkills),
        'Публикация — '+show(row.publishedAt||row.publicationDateRaw)+' · Обнаружена — '+show(row.firstSeenAt),
        row.availabilityStatus, row.shortlistStatus
      ].filter(Boolean).join('  \n   ')
      return `${start+i+1}. **${company}**: ${role} · ${location} · ${novelty} · ${fit} · отклик: ${inline(row.applicationStatus, 'UNKNOWN')}${enrichment}  \n   ${extra}`
    })
    return [`**${heading}: ${start+1}–${start+rows.length} из ${items.length}** (${page+1}/${pageCount})`, '', ...rows].join('\n')
  })
}
