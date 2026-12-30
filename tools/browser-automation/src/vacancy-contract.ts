import {direct} from './job-detail.ts'
export function summarize(text:string,duties?:string[]){
 const excerpts=Array.isArray(duties)?duties.filter(d=>typeof d==='string'&&/[а-яё]{3}/i.test(d)&&text.includes(d)).slice(0,2):[]
 if(excerpts.length){
  const summary=excerpts.map(d=>d.replace(/[.;,]+$/,'')).join('. ')
  return summary.length>365?summary.slice(0,360).replace(/\s+\S*$/,'')+'…':summary+'.'
 }
 const lines=text.split(/\n(?:С нами ты будешь:|Вам предстоит:)\n/i).at(-1)!.split(/\n/).map(s=>s.trim()).filter(s=>s.length>=32)
 const ru=lines.filter(s=>/[а-яё]{3}/i.test(s))
 if(ru.length){
  const selected=ru.filter(l=>/предстоит|разрабат|проектир|отвеча|созда|поддерж|обеспеч|управл|консультир|участв|задач|организац|развива/i.test(l))
  const summary=(selected.length?selected:ru).slice(0,2).join(' ').replace(/\s+/g,' ')
  return summary.length<=370?summary:summary.slice(0,365).replace(/\s+\S*$/,'')+'…'
 }
 const phrases=[
  ['広告運用','управление рекламными кампаниями'],['予算管理','управление бюджетом'],['データ分析','анализ данных'],['メディア選定','выбор рекламных площадок'],
  ['credit risk management','управление кредитным риском'],['forecasting and risk models','разработка прогнозных моделей и моделей риска'],['risk and data analysis','анализ рисков и данных'],
  ['business planning','бизнес-планирование'],['client business','работа с клиентами'],['marketing','маркетинг'],['sales','продажи'],['energy business','энергетический бизнес'],['recruitment','подбор персонала']
 ].filter(([word])=>text.toLowerCase().includes(word)).map(([,value])=>value)
 if(phrases.length)return 'В описании упомянуты '+phrases.slice(0,5).join(', ')+'.'
 const topics=[['software development','разработка ПО'],['cloud','облачные технологии'],['data analysis','анализ данных'],['leadership','руководство'],['payments','платежи'],['banking','банковское дело'],['machine learning','машинное обучение'],['engineering','инженерная работа'],['security','безопасность'],['customer support','поддержка клиентов']].filter(([w])=>text.toLowerCase().includes(w)).map(([,v])=>v)
 return (topics.length?'В описании упомянуты '+topics.join(', ')+'. ':'')+'Фрагмент оригинала — '+(lines[0]||text).slice(0,240)
}
export function contract(r:any){
 const sourceListingUrl=r.sourceListingUrl||r.sourceEvidence?.searchUrl||r.sourcePortalUrl||null
 const originalUrl=r.originalUrl||r.supplied||r.vacancyUrl||r.url||null
 const canonicalUrl=r.directUrlStatus==='DIRECT_URL_UNAVAILABLE'?null:direct(r.canonicalUrl,sourceListingUrl)
 let sourceDomain=r.sourceDomain
 try{sourceDomain ||= new URL(sourceListingUrl||originalUrl||canonicalUrl).hostname}catch{}
 const sourceName=r.sourceName||(r.source==='career'?r.company:r.source)||sourceDomain
 const skills=(r.skillMatching||[]).filter((s:any)=>s.jobRequirementEvidence)
 const names=(status:string)=>skills.filter((s:any)=>s.matchStatus===status).map((s:any)=>s.skillName)
 const descriptionRaw=typeof r.descriptionRaw==='string'&&r.descriptionRaw.trim()?r.descriptionRaw:null
 const record:any={...r,vacancyId:r.internalVacancyId||r.vacancyId,sourceId:r.sourceId||sourceDomain||r.source,sourceName,sourceDomain,sourceListingUrl,originalUrl,
  canonicalUrl,directUrlStatus:canonicalUrl?r.directUrlStatus||'UNVERIFIED':'DIRECT_URL_UNAVAILABLE',
  publishedAt:r.datePosted||r.publishedAt,descriptionRaw,descriptionSummary:descriptionRaw?r.descriptionSummary||summarize(descriptionRaw,r.responsibilities):null,
  extractionEvidence:r.extractionEvidence||r.sourceEvidence,matchedSkills:r.matchedSkills||names('STRONG_MATCH'),
  missingSkills:r.missingSkills||names('PARTIAL_MATCH'),partialSkills:names('PARTIAL_MATCH')}
 record.missingReasons={}
 for(const key of 'vacancyId sourceId sourceName sourceDomain sourceListingUrl originalUrl resolvedUrl canonicalUrl company originalTitle location remotePolicy salary publishedAt firstSeenAt lastSeenAt descriptionRaw descriptionSummary responsibilities requirements requiredSkills matchedSkills missingSkills fitScore discoveryStatus availabilityStatus applicationStatus enrichmentStatus extractionEvidence'.split(' ')){
  const v=record[key]
  if(v==null||v===''||Array.isArray(v)&&!v.length){
   record[key]=null
   record.missingReasons[key]=key==='canonicalUrl'?'DIRECT_URL_UNAVAILABLE':key==='fitScore'?r.exclusionReason||'INSUFFICIENT_EVIDENCE':key.startsWith('description')?r.detailError||'DESCRIPTION_UNAVAILABLE':'NOT_OBSERVED'
  }else if(v==='UNKNOWN')record.missingReasons[key]='NOT_CONFIRMED'
 }
 record.shortlistStatus=['CLOSED','ARCHIVED','REMOVED'].includes(record.availabilityStatus)||['APPLIED','REJECTED','IN_PROCESS'].includes(record.applicationStatus)?'EXCLUDED':record.availabilityStatus!=='ACTIVE'||record.applicationStatus!=='NOT_APPLIED'||!record.discoveryStatus||record.discoveryStatus==='UNKNOWN'?'NEEDS_REVIEW':'ACTIVE'
 return record
}
