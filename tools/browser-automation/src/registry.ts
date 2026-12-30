import {renderDailyChat} from './chat-report.ts'
export function sections(rows:any[]){
 const filters:Record<string,(r:any)=>boolean>={
  'Полностью обработанные вакансии':r=>!!r.descriptionRaw&&r.directUrlStatus==='VERIFIED'&&r.fitScore!=null&&r.shortlistStatus!=='NEEDS_REVIEW',
  'Требуют дополнительной проверки':r=>r.shortlistStatus==='NEEDS_REVIEW'||r.directUrlStatus!=='VERIFIED'||r.enrichmentStatus==='PENDING',
  'Не удалось получить описание':r=>!r.descriptionRaw,
  'Не удалось получить прямую ссылку':r=>!r.canonicalUrl,
  'Архивные':r=>['CLOSED','ARCHIVED','REMOVED'].includes(r.availabilityStatus),
  'Ранее отправленные отклики':r=>['APPLIED','IN_PROCESS','REJECTED'].includes(r.applicationStatus)
 }
 return Object.fromEntries(Object.entries(filters).map(([name,test])=>[name,rows.filter(test).map(r=>r.vacancyId)]))
}
export function registryHtml(rows:any[]){
 const esc=(v:any)=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
 const groups=sections(rows)
 const membership=Object.values(groups).map(ids=>new Set(ids))
 const cards=rows.map((r,i)=>{
  const label=esc(r.originalTitle)||'Должность неизвестна'
  const title=r.canonicalUrl?'<a rel="noreferrer" href="'+esc(r.canonicalUrl)+'">'+label+'</a>':label+' · DIRECT_URL_UNAVAILABLE'
  const content=renderDailyChat([r])[0].split('\n').slice(3).join('\n')
  const catalog=!r.canonicalUrl&&/^https?:\/\//.test(r.sourceListingUrl)?'<a href="'+esc(r.sourceListingUrl)+'" rel="noreferrer">Каталог</a>':''
  return '<article data-id="'+esc(r.vacancyId)+'" data-group="'+membership.flatMap((ids,n)=>ids.has(r.vacancyId)?[n]:[]).join(' ')+'"><h2>'+(i+1)+'. '+esc(r.company)+' · '+title+'</h2>'+catalog+'<b>'+esc([r.location,r.discoveryStatus,r.fitScore??'без оценки',r.applicationStatus].join(' · '))+'</b><p>'+esc(content.replace(/\\([*_[\]<>#|])/g,'$1'))+'</p><details><summary>Полное описание</summary><pre>'+esc(r.descriptionRaw||r.missingReasons?.descriptionRaw)+'</pre></details></article>'
 })
 return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Реестр вакансий</title>
 <style>body{max-width:900px;margin:auto;font:16px/1.5 system-ui;background:#f3f6f8;color:#132944}article,header{padding:18px;margin:12px;background:white;border-radius:12px}h2{font-size:19px}a{color:#07599c}summary{cursor:pointer}pre,p{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}button,select,input{padding:8px;max-width:100%}</style>
 <header><h1>Реестр вакансий</h1><input id="q" placeholder="Поиск"><select id="group"><option value="">Все вакансии</option>${Object.entries(groups).map(([name,ids],n)=>'<option value="'+n+'">'+name+' ('+ids.length+')</option>').join('')}</select><br><button id="prev">Назад</button> <output id="count"></output> <button id="next">Далее</button></header>
 ${cards.join('\n')}<script>
 const rows=[...document.querySelectorAll('article')],get=id=>document.getElementById(id)
 let start=0
 function draw(n){
 const g=get('group').value
 const filtered=rows.filter(r=>(!g||r.dataset.group.split(' ').includes(g))&&r.textContent.toLowerCase().includes(get('q').value.toLowerCase()))
 start=Math.max(0,n)
 const visible=new Set(filtered.slice(start,start+10))
 rows.forEach(r=>r.hidden=!visible.has(r))
 get('count').textContent=(filtered.length?start+1:0)+'–'+(start+visible.size)+' из '+filtered.length
 get('prev').disabled=!start
 get('next').disabled=start+10>=filtered.length
 }
 get('q').oninput=get('group').onchange=()=>draw(0)
 get('next').onclick=()=>draw(start+10)
 get('prev').onclick=()=>draw(start-10)
 draw(0)</script>`
}
