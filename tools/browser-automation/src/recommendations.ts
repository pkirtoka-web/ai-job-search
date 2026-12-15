// A technical director can lead either IT or physical production.
export function isStageOperations(row: any): boolean {
  const title = String(row.originalTitle || row.title || '')
  if (!/техническ\S* директор|technical director|head of production/i.test(title)) return false
  const evidence = [title, row.descriptionRaw, row.descriptionText, row.rawCardText,
    row.sourceEvidence?.text, ...(Array.isArray(row.sourceEvidence?.ancestors) ? row.sourceEvidence.ancestors : [])].filter(Boolean).join(' ')
  return /заведующ\S* постановочной частью|звукорежисс[её]р|художник\S* по свету|сценическ\S* оборудован|светов\S* и видеооборудован|stage lighting|stage equipment|live sound engineering/i.test(evidence)
}

export function showInDailyList(row: any): boolean {
  if (isStageOperations(row) || row.relevanceStatus === 'REJECTED') return false
  const title = String(row.originalTitle || row.title || '').normalize('NFKC').trim()
  // These are business or physical operations even at a software company.
  if (/\b(?:sales|recruiter|recruitment|account executive|marketing|facilities|stage manager)\b|продаж|рекрут|маркетолог|подбор\S* персонала|главный механик|эксплуатаци\S* (?:здани|недвижимости)/iu.test(title)) return false
  const itDomain = /(?<![\p{L}\p{N}])(?:software|SaaS|DevOps|SRE|cloud|cybersecurity|data platform|data engineering|machine learning|AI|ML|LLM|ИТ|кибербезопасност\p{L}*|программн\p{L}* обеспечени\p{L}*)(?![\p{L}\p{N}])/iu
  const itRole = /\b(?:engineer|developer|architect|lead|head|director|CTO|chief|VP)\b|разработчик|архитектор|инженер|руководитель|директор/iu
  if (/\b(?:head of IT|IT director|director of IT|chief information officer|software developer)\b|директор по информационным технологиям|ИТ[- ]директор/iu.test(title)) return true
  if (itRole.test(title) && itDomain.test(title)) return true
  // CTO, technology and engineering titles can refer to non-IT disciplines.
  if (!/\b(?:CTO|CIO|CDTO|CPTO|technology|technical|engineering|architect)\b|технолог|техническ|архитектор|разработк|цифровой трансформации/iu.test(title)) return false
  const description = String(row.descriptionRaw || row.descriptionText || row.description || '').split(/About the job/i).pop() ?? ''
  const duties = [description, row.rawCardText, ...(Array.isArray(row.responsibilities) ? row.responsibilities : [])].filter(Boolean).join('\n')
  return /software (?:engineering|development|architecture|platform)|cloud (?:architecture|infrastructure|platform)|core banking systems?|data (?:platform|engineering)|AI\/HPC infrastructure|IT (?:strategy|infrastructure|architecture)|event-driven|AI-enabled SDLC|разработк\p{L}* (?:ПО(?!\p{L})|программ\p{L}*|приложени\p{L}*)|ИТ[- ](?:стратег|архитектур|платформ)|языковой модел/iu.test(duties)
}
