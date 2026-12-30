export async function portalDom(action:string,query:string,selector:string){
 const delay=(ms:number)=>new Promise(r=>setTimeout(r,ms))
 const visible=(e:Element)=>e.getClientRects().length>0
 const all=(s:string)=>Array.from(document.querySelectorAll<HTMLElement>(s)).filter(visible)
 const label=(e:HTMLElement)=>(e.innerText||e.getAttribute('aria-label')||e.title||'').trim()
 const safe=(s:string)=>{
  try{
   const u=new URL(s,location.href)
   if(!/^https?:$/.test(u.protocol)||u.username||u.password)return null
   if([...u.searchParams.keys()].some(k=>/^(token|auth|session|password|signature)$/i.test(k)))return null
   return u.href
  }catch{return null}
 }
 const input=()=>all('input:not([disabled])').find(e=>/search|keyword|job title|position|ваканс|должност|професси|поиск|направлен|специальност|buscar/i.test(
  ['placeholder','aria-label','name','type'].map(a=>e.getAttribute(a)).join(' '))&&!/city|location|email|город/i.test((e as HTMLInputElement).placeholder)) as HTMLInputElement|undefined
 const more=()=>all('a,button,[role=button]').find(e=>!e.matches(':disabled,[aria-disabled=true]')&&
  (/^(?:next(?: page)?|следующая(?: страница)?|далее|показать (?:еще|ещё)(?:\s+\d+)?(?: вакансий)?|load more(?: jobs)?|show more(?: jobs)?|see more jobs|mais vagas|›|→)$/i.test(label(e))||e.matches('[rel=next]')))
 const signature=()=>(document.body?.innerText||'').slice(0,18000)
 for(let i=0;i<8&&(document.readyState==='loading'||!document.body||location.protocol==='about:');i++)await delay(400)
 if(!document.body||!/^https?:$/.test(location.protocol)){
  return {reason:'SOURCE_UNAVAILABLE',detail:document.body?.innerText.match(/ERR_[A-Z_]+/)?.[0]||'No HTTP document',url:null,cards:[]}
 }
 const before=signature()
 if(action==='query'){
  if(location.hostname==='yandex.ru')return {failed:'Use listing query URL'}
  const el=input()
  if(!el)return {failed:'search input disappeared'}
  const form=el.form
  if(form&&(form.method.toLowerCase()!=='get'||/login|subscribe|apply|register/i.test(form.action)))return {failed:'not a search form'}
  const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!
  set.call(el,query)
  el.dispatchEvent(new Event('input',{bubbles:true}))
  el.dispatchEvent(new Event('change',{bubbles:true}))
  await delay(200)
  const submit=Array.from((form??el.parentElement?.parentElement??document).querySelectorAll<HTMLElement>('button,input[type=submit]'))
    .find(b=>visible(b)&&/^(?:найти|поиск|искать|применить|search|search jobs|find jobs|buscar)$/i.test(label(b)||(b as HTMLInputElement).value))
  if(form)form.target='_self'
  if(submit)submit.setAttribute('formtarget','_self')
  if(submit&&form)submit.click()
  else if(form&&form.method.toLowerCase()==='get')form.requestSubmit()
  else for(const type of ['keydown','keyup'])el.dispatchEvent(new KeyboardEvent(type,{key:'Enter',code:'Enter',bubbles:true}))
 }else if(action==='next'){
  const control=more()
  if(control instanceof HTMLAnchorElement)control.target='_self'
  control?.click()
 }
 else if(action==='scroll')window.scrollTo(0,document.body.scrollHeight)
 if(action!=='read'){
  for(let n=0;n<10&&before===signature();n++)await delay(250)
 }
 await delay(450)
 const body=document.body?.innerText||''
 const reason=/captcha|verify you are human|я не робот|подтвердите, что вы не робот/i.test(body.slice(0,1200))?'CAPTCHA':
 /access denied|доступ запрещен|403 forbidden|just a moment/i.test(document.title+' '+body.slice(0,400))?'ACCESS_DENIED':
 /\/(?:login|authwall|signin)\b/i.test(location.pathname)?'AUTH_REQUIRED':
 /404|page not found|страница не найдена|ERR_[A-Z]+/.test(document.title+' '+body.slice(0,250))?'SOURCE_UNAVAILABLE':null
 const links=all('a[href]') as HTMLAnchorElement[]
 const listing=links.filter(a=>a.href!==location.href&&!a.target.includes('download')&&
 /^(?:все вакансии|открытые вакансии|вакансии|найти вакансию|смотреть вакансии|посмотреть вакансии|(?:view |see |explore |browse |search |show |our |find |check out )*(?:all |open |current |available )*(?:jobs|positions|roles|openings|vacancies|opportunities)|job openings|carreiras|vagas|ver vagas)(?:\s*\(?\d+\)?)?$/i.test(label(a)))
 const cards=new Map<string,any>()
 function add(title:string,url:string|null,raw:string,extra:any={}){
  if(!title||title.length>300||/^(?:save(?: job)?|saved|share(?: job)?|apply(?: now)?|сохранить|в избранное|откликнуться|поделиться)$/i.test(title.trim())||/^(?:see open roles|all vacancies|view all jobs|все вакансии|смотреть вакансии)$/i.test(title)||listing.some(a=>a.href===url))return
  if(!cards.has(url||extra.cardId||raw))cards.set(url||extra.cardId||raw,{title,url,raw:raw.slice(0,1500),...extra})
 }
 function ld(v:any){
  if(Array.isArray(v))return v.forEach(ld)
  if(v?.['@type']==='JobPosting')add(v.title,v.url?safe(v.url):null,v.title,{datePosted:v.datePosted,validThrough:v.validThrough,method:'JSON-LD'})
  else if(v&&typeof v==='object')Object.values(v).forEach(ld)
 }
 for(const e of document.querySelectorAll('script[type="application/ld+json"]')){
  try{ld(JSON.parse(e.textContent||'null'))}catch{continue}
 }
 for(const el of all(selector||'a[href], [itemtype*="JobPosting"],[data-job-id],[data-vacancy-id],[data-job-url],[onclick*="job" i],[onclick*="vacanc" i],.job-card,.vacancy-card')){
  const a=(el.matches('a')?el:el.querySelector('a[href]')) as HTMLAnchorElement|null
  const target=el.getAttribute('data-job-url')||el.getAttribute('data-href')||el.getAttribute('data-url')||el.getAttribute('onclick')?.match(/(?:open\(|(?:location(?:\.href)?\s*=|push\())\s*['"]([^'"]+)['"]/)?.[1]||a?.getAttribute('href')
  const resolved=target&&target!=='#'?safe(target):null
  const url=resolved===location.href?null:resolved
  const cardId=el.dataset.jobId||el.dataset.vacancyId
  const interactive=!!cardId||el.matches('.job-card,.vacancy-card,[data-job-url],[onclick]')
  if(url&&/guidelines|talent-community|join-our-team|hiring-process|privacy-policy|how-to-apply|cookie-policy|\/jobs\/(?:team|city|location|category)[_/]/i.test(url))continue
  if(el.closest('header,footer,nav,[role=navigation]')||el.matches('button[aria-pressed],[data-action*=save i]'))continue
  if(url&&new URL(url).hostname==='yandex.ru'&&!/\/jobs\/vacancies\/[^/]*\d{4,}\/?$/.test(new URL(url).pathname))continue
  if(!selector&&!interactive&&el.matches('a')&&!/greenhouse\.io\/[^/]+\/jobs\/\d+/i.test(url||'')&&!/\/publications\/[^/]+\/[\da-f-]{30,}/i.test(url||'')&&!/(?:\/(?:publications|jobs?|openings?|positions?|vacanc(?:y|ies)|offers?|vagas?|roles?|careers?|postings?)\/(?:[^/?#]+\/)*[^/?#]*\d[^/?#]*|\/(?:jobs?|positions?|vacancies|vacancy|openings|offers|vagas|roles)\/[\w-]{8,}|[?&](?:gh_jid|jobId|vacancyId)=|jobs\.(?:lever\.co|ashbyhq\.com)\/[^/]+\/[^/]+)/i.test(url||'')&&!/[#?&](?:!?\/)?(?:id=|job|vacanc|position|role)/i.test(url||''))continue
  if(a&&url&&!interactive&&!url.includes("#")&&!selector&&/(?:^|\/)(?:careers?|jobs?|vacancies|openings|positions|vagas)\/?$/i.test(new URL(url).pathname)&&!/[?&](?:gh_jid|jobId|vacancyId)=/i.test(url))continue
  const raw=label(el)
  const lines=raw.split('\n').map(x=>x.trim()).filter(Boolean)
  const mts=location.hostname==='job.mts.ru'&&/^\d+ .+ \d{4}/.test(lines[0])&&lines.length>4
  const mvideo=location.hostname==='career.mvideoeldorado.ru'&&lines.length>=3
  const heading=el.querySelector<HTMLElement>('h2,h3,h4,[data-title],[itemprop=title]')?.innerText
  const title=heading||(mvideo?lines[1]:mts?lines[4]:lines[0])||''
  if(!/^(?:apply|apply now|откликнуться|подробнее|read more|learn more|view job|details|next|\d+)$/i.test(title))add(title,url,raw,{cardId,interactive,...(mvideo?{location:lines[0],publicationDateRaw:lines[2]}:{}),...(mts?{location:lines[3],publicationDateRaw:lines[0]}:{})})
 }
 // Some portals wrap the vacancy link in a card header and expose an apply link alongside it.
 for(const link of links){
  if(!/\/vacancy\/[^/]+\/[^/]+\/[0-9a-f-]{36}\/?$/i.test(link.pathname))continue
  const title=label(link)
  if(/^(?:откликнуться|apply|apply now)$/i.test(title))continue
  const url=safe(link.href)
  if(url)add(title,url,title,{method:'vacancy path'})
 }
 const empty=body.match(/(?:no (?:matching |open |available )?(?:jobs|vacancies|positions|results|openings|roles)(?: found)?|ничего не нашли|ничего не найдено|не нашли вакансий|вакансий нет|не найдено ни одной вакансии|нет подходящих вакансий|вакансий не найдено|вакансии не найдены|по вашему запросу ничего не найдено|nenhuma vaga encontrada)/i)?.[0]
 const count=body.match(/(?:вакансий|вакансии|results|jobs|open positions)\s*[:(]?\s*(\d{1,5})\b/i)?.[1]??body.match(/\b(\d{1,5})\s+(?:ваканси[ияй]|jobs|open positions|results)/i)?.[1]
 const field=/job|career|vacanc|ваканс|работа|open roles|vagas/i.test(document.title+' '+location.pathname+' '+body.slice(0,650))?input():undefined
 const form=field?.form
 let searchUrl=null
 if(field?.name&&form?.method==='get'&&form.action&&new URL(form.action).origin===location.origin){
  const u=new URL(form.action)
  u.searchParams.set(field.name,'QUERY_VALUE')
  searchUrl=safe(u.href)
 }
 if(location.hostname==='yandex.ru'&&location.pathname.startsWith('/jobs'))searchUrl='https://yandex.ru/jobs/vacancies?from=jobs&text=QUERY_VALUE'
 return {url:safe(location.href),title:document.title.slice(0,180),reason,cards:[...cards.values()],empty,count:count?Number(count):null,
  candidatePaths:cards.size?[]:links.filter(a=>/vacanc|jobs?|position|opening/i.test(a.pathname)&&a.pathname.split('/').length>4).slice(0,8).map(a=>[label(a).slice(0,90),a.pathname]),
  listing:listing.map(a=>safe(a.href)).find(x=>x&&x!==safe(location.href)),input:!!field||!!searchUrl,value:field?.value,searchUrl,
  next:!!more(),pagination:!!all('[class*=pagination i] a,[aria-label*=pagination i] a').length,
  changed:before!==signature(),busy:!!all('[aria-busy=true],.skeleton').length}
}
