import {decodeEvidence} from './decode-evidence.ts'

export function direct(value:any,listing?:string|null):string|null{
 if(!value||/^(?:javascript:|mailto:|#?$)/i.test(value))return null
 try{
  const u=new URL(value,listing||undefined)
  if(!/^https?:$/.test(u.protocol)||u.username||u.password)return null
  for(const key of [...u.searchParams.keys()])if(/^(?:utm_(?:source|medium|campaign|term|content|id)|gclid|fbclid|hhtmFrom|hhtmFromLabel|trackingId)$/i.test(key))u.searchParams.delete(key)
  if(listing){
   const list=new URL(listing)
   for(const k of [...list.searchParams.keys()])if(/^utm_(?:source|medium|campaign|term|content|id)$/i.test(k))list.searchParams.delete(k)
   if(u.href===list.href||u.href===direct(listing))return null
  }
  if(/^\/(?:search|feed|posts|jobs\/search|jobs\/collections|vacancies\/all)(?:\/|$)/i.test(u.pathname))return null
  if(/^#(?:jobs?|job-listings|vacancies|openings|positions|careers?|top|apply)$/i.test(u.hash)&&/\/(?:careers?|jobs?|vacancies)\/?$/.test(u.pathname))return null
  const id=/[?&](?:id|job_?id|vacancy_?id|gh_jid|position|vacancy|job|code)=.+|#(?:!?\/)?(?:jobs?|vacanc|position|role|\d)[^\s]+/i.test(u.href)
  if(!id&&/(?:^\/$|\/(?:careers?|jobs?|vacanc(?:ies|y)|openings|search|listing|positions|feed|posts|job-search|catalog|index\.html)\/?$)/i.test(u.pathname))return null
  return u.href
 }catch{return null}
}

// Serialized for evaluate_script. No browser globals are read outside the owned tab.
export async function detailDom(expected:string){
 const wait=(n:number)=>new Promise(r=>setTimeout(r,n))
 const clean=(node:Element)=>{
  const c=node.cloneNode(true) as HTMLElement
  c.querySelectorAll('nav,footer,aside,script,style,iframe,form,button,[hidden],[aria-hidden=true],[role=navigation],[class*="recommend" i],[class*="similar" i],[class*="related" i],[class*="advert" i],.ads').forEach(e=>e.remove())
  c.querySelectorAll('p,br,li,h1,h2,h3,h4,div,section,tr').forEach(e=>{e.before('\n');e.after('\n')})
  return (c.textContent||'').replace(/[ \t]+/g,' ').replace(/\s*\n\s*/g,'\n').trim()
 }
 const html=(v:any)=>typeof v==='string'?clean(new DOMParser().parseFromString(v,'text/html').body):null
 const selector='[role=dialog],dialog[open],[itemprop=description],article,[data-qa="vacancy-description"],.jobs-description,.description,main,[role=main]'
 for(let n=0;n<12&&!Array.from(document.querySelectorAll(selector)).some(x=>(x.textContent||'').trim().length>150);n++)await wait(400)
 const root=document.querySelector('dialog[open],[role=dialog]:not([aria-hidden=true])')||document
 const get=(s:string)=>root.querySelector<HTMLElement>(s)?.innerText?.trim()
 const button=Array.from(root.querySelectorAll<HTMLButtonElement>('button:not([type=submit])')).find(e=>/^(?:show more|see more|read more|показать полностью|развернуть описание|читать далее)$/i.test(e.innerText.trim())&&!e.form)
 if(button){button.click();await wait(700)}
 const postings:any[]=[]
 function parse(v:any){
  if(!v||typeof v!=='object')return
  if([v['@type']].flat().includes('JobPosting')){
   postings.push({title:v.title,company:v.hiringOrganization?.name,descriptionRaw:html(v.description),datePosted:v.datePosted,validThrough:v.validThrough,location:[v.jobLocation].flat()[0]?.address?.addressLocality,remotePolicy:v.jobLocationType,salary:v.baseSalary,jobUrl:v.url,method:'JobPosting'})
  }else Object.values(v).forEach(parse)
 }
 document.querySelectorAll('script[type="application/ld+json"]').forEach(e=>{try{parse(JSON.parse(e.textContent||''))}catch{}})
 const normalize=(v:string)=>v?.trim().replace(/\s+/g,' ').toLowerCase()
 const heading=Array.from(root.querySelectorAll<HTMLElement>('h1,h2,h3,[role=heading],div,span,[class*=title i]')).find(e=>!e.closest('aside,nav,footer,[class*=similar i],[class*=related i],[class*=recommend i]')&&e.childElementCount<4&&e.getClientRects().length&&normalize(e.innerText)===normalize(expected)&&!e.closest('nav,footer,aside'))
 const title=heading?.innerText||get('h1,[itemprop=title],.job-details-jobs-unified-top-card__job-title')||get('h2')
 const company=get('[itemprop=hiringOrganization],[data-qa=vacancy-company-name],.job-details-jobs-unified-top-card__company-name')
 const description=['[itemprop=description]','article','[data-qa=vacancy-description],.jobs-description,.description,[class*=vacancy-description i],[class*=job-description i]','dialog[open],[role=dialog],main,[role=main]','section'].map(s=>root.querySelector(s)).find(e=>e&&(e.textContent||'').length>80)
 let body=description|| (root!==document?root as Element:null)
 if(heading){
  let box:HTMLElement|null=heading
  while(box&&box!==document.body&&box.innerText.length<1200)box=box.parentElement
  if(box&&box!==document.body&&(!body||!body.contains(heading))&&!root.querySelector('[itemprop=description],[data-qa=vacancy-description],.jobs-description'))body=box
 }
 if(heading&&root===document&&document.querySelector('main')?.contains(heading)&&!document.querySelector('[itemprop=description],[data-qa=vacancy-description],.jobs-description')){
  const main=document.querySelector('main')!
  if(postings.some(v=>v.descriptionRaw?.endsWith('...'))&&main.innerText.length>2000)body=main
 }
 if(body&&heading&&body.contains(heading)){
  const range=document.createRange()
  range.selectNodeContents(body)
  range.setStartAfter(heading)
  const container=document.createElement('div')
  container.append(range.cloneContents())
  body=container
 }
 return {url:location.href,pageTitle:document.title,postings,title,company,modal:root!==document,
  location:get('[itemprop=jobLocation],[data-qa=vacancy-view-location]'),datePosted:root.querySelector('[itemprop=datePosted],time[datetime]')?.getAttribute('datetime'),
  descriptionRaw:body?clean(body).split(/\n(?:Похожие вакансии|Другие вакансии|Рекомендуемые вакансии|Similar jobs|Related openings|Откликнуться на вакансию)(?:\n|$)/i)[0]:null,method:'DOM',apply:!!get('[data-qa=vacancy-response-link-top],.jobs-apply-button')}
}
export function cleanDescription(text:string){
 return text.split(/\n(?:© ЯндексУсловия использования|Теги(?=\n#)|Наш телеграм канал [^\n]+|Похожие вакансии|Другие вакансии|Similar jobs|Related openings)(?:\n|$)/i)[0].replace(/^Позвонить \(\+[^\n]+\n/gm,'').trim()
}
export function validateDetail(card:any,data:any){
 const norm=(t:any)=>String(t||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu,' ').trim()
 const title=norm(card.originalTitle||card.title)
 const company=norm(String(card.company?.name||card.company||'').split(/ — | \(/)[0])
 const listing=card.sourceListingUrl||card.sourceEvidence?.searchUrl
 const final=direct(data.url,listing)
 if(!final&&!data.modal)throw Error('No direct vacancy route')
 const domain=(s:string)=>{try{return new URL(s).hostname.replace(/^www\./,'')}catch{return ''}}
 const owned=card.source==='career'&&!/общем портале/.test(card.company||'')&&!/greenhouse|lever\.co|ashbyhq|workdayjobs|gulftalent|habr\.com|quick-offer/i.test(domain(listing))&&!!domain(listing)&&domain(data.url)===domain(listing)
 const equal=(s:any)=>title&&(norm(s)===title||domain(listing)==='team.vk.company'&&norm(s).startsWith(title+' в ')&&norm(s).slice(title.length+3).split(' ').every((w:string)=>norm(card.rawCardText).split(' ').includes(w)))
 const matches=(data.postings||[]).filter((p:any)=>equal(p.title)&&p.descriptionRaw)
 if(matches.length>1)throw Error('Ambiguous JobPosting')
 const structured=matches[0]
 const truncated=(text:string)=>text?.length>=500&&/(?:\.\.\.|…)\s*$/.test(text)
 const d=structured&&truncated(structured.descriptionRaw)&&data.descriptionRaw?.length>structured.descriptionRaw.length&&equal(data.title)?{...structured,descriptionRaw:data.descriptionRaw,method:'DOM'}:structured||data
 if(!equal(d.title))throw Error('Title mismatch: '+String(d.title).slice(0,120))
 const name=norm(d.company||data.company)
 const employer=company.split(/ карьерный сайт| тинькофф/)[0]
 const sharedPortal=!!d.company&&/общем портале/i.test(card.company||'')&&domain(listing)===domain(data.url)&&domain(data.url).includes(name.replaceAll(' ',''))
 const confirmedName=name===employer||(' '+name+' ').includes(' '+employer+' ')||sharedPortal
 const employerText=norm(data.pageTitle)+' '+norm(data.descriptionRaw)
 const employerInText=(' '+employerText+' ').includes(' '+employer+' ')
 if(!employer||!(name?confirmedName:owned||employerInText))throw Error('Employer unconfirmed')
 const descriptionRaw=cleanDescription(String(d.descriptionRaw||''))
 if(truncated(descriptionRaw))throw Error('Description appears truncated')
 if(descriptionRaw.length<60||/captcha|access denied|verify you are human|sign in to linkedin/i.test(descriptionRaw))throw Error('Description unavailable')
 const expired=d.validThrough&&Date.parse(d.validThrough)<Date.now()
 const canonicalUrl=data.modal&&!final?null:final
 return {...(sharedPortal?{company:d.company,sourceName:card.company}:{}),descriptionRaw,descriptionText:descriptionRaw,canonicalUrl,resolvedUrl:data.url,originalUrl:card.originalUrl||card.vacancyUrl||card.canonicalUrl||card.url,
  directUrlStatus:canonicalUrl?'VERIFIED':'DIRECT_URL_UNAVAILABLE',location:d.location||card.location,datePosted:d.datePosted,remotePolicy:d.remotePolicy,salary:d.salary,
  availabilityStatus:expired?'ARCHIVED':data.apply?'ACTIVE':card.availabilityStatus||'UNKNOWN',
  extractionEvidence:{method:d.method,title:d.title,company:d.company||data.company||domain(listing),titleConfirmed:true,employerConfirmed:true,observedAt:new Date().toISOString(),url:data.url,validThrough:d.validThrough},detailAttempted:true}
}
export async function extract(client:any,page:number,card:any){
 const read=async()=>decodeEvidence(await client.evaluateScript(page,'async () => ('+detailDom.toString()+')('+JSON.stringify(card.originalTitle||card.title)+')'))
 let data
 try{data=await read()}catch(e){
  if(!/context.*destroyed|navigation|same JavaScript world/i.test(String(e)))throw e
  await new Promise(r=>setTimeout(r,1200))
  data=await read()
 }
 if((!data?.title||!data?.descriptionRaw)&&!data?.postings?.length){await new Promise(r=>setTimeout(r,1000));data=await read()}
 if(data?.url&&!data.descriptionRaw&&!data.postings?.length){
  const visible=decodeEvidence(await client.evaluateScript(page,`()=>{
   const h=document.querySelector('h1')
   if(!h)return null
   const lines=[]
   for(let e=h.nextElementSibling;e;e=e.nextElementSibling){
    if(e.matches('aside,footer,nav,form')||/похожие вакансии|similar jobs/i.test(e.textContent.slice(0,70)))break
    if(e.getClientRects().length)lines.push(e.innerText)
   }
   return lines.join('\\n')
  }`))
  if(typeof visible==='string'&&!visible.includes('untrusted-data'))data={...data,descriptionRaw:visible,method:'MCP_VISIBLE'}
 }
 return validateDetail(card,data)
}
export function* batches<T>(values:Iterable<T>,size:number){
 if(!Number.isInteger(size)||size<1)throw Error('Invalid maxDetails')
 let batch:T[]=[]
 for(const value of values){batch.push(value);if(batch.length===size){yield batch;batch=[]}}
 if(batch.length)yield batch
}
