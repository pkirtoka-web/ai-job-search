const fields = ['datePosted','firstSeenAt','lastSeenAt'] as const
type DateField = typeof fields[number]
export function calendarDay(value:string|null|undefined,timezone:string):string|null{
 if(!value)return null
 if(/^\d{4}-\d{2}-\d{2}$/.test(value))return value
 const d=new Date(value);if(!Number.isFinite(d.getTime()))return null
 const f=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d)
 return ['year','month','day'].map(k=>f.find(p=>p.type===k)?.value).join('-')
}
export function shiftDay(day:string,days:number):string{
 const d=new Date(day+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+days); return d.toISOString().slice(0,10)
}
export function approximatePublication(raw:string|null|undefined, observedAt:string|null, timezone:string){
 const m=raw?.match(/^\s*(\d+)\s+(hour|day|week)s? ago\s*$/i)
 if(!m||!observedAt||!Number.isFinite(new Date(observedAt).getTime()))return null
 const unit=m[2].toLowerCase(), n=Number(m[1])
 const estimate=new Date(new Date(observedAt).getTime()-n*(unit==='hour'?3600000:unit==='day'?86400000:604800000))
 return calendarDay(estimate.toISOString(),timezone)
}
export function parseReportFilters(args:string[],reference:string,timezone:string){
 const today=calendarDay(reference,timezone)
 if(!today)throw new Error('Invalid report reference date')
 const read=(flag:string)=>{const i=args.indexOf(flag);if(i<0)return [];if(!args[i+1]||args[i+1].startsWith('--'))throw new Error(flag+' requires a value');return [args[i+1]]}
 const dates=fields.flatMap(field=>read({'datePosted':'--published','firstSeenAt':'--first-seen','lastSeenAt':'--last-seen'}[field]).map(value=>{
  if(value==='unknown')return {field,unknown:true}
  const relative:Record<string,number>={today:0,yesterday:1,'7d':6,'14d':13,'30d':29}
  if(Object.hasOwn(relative,value)){
   const since=shiftDay(today,-relative[value]); return {field,since,until:value==='yesterday'?since:today}
  }
  const range=value.match(/^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/)
  const valid=(day:string)=>{try{return shiftDay(day,0)===day}catch{return false}}
  if(!range||range[1]>range[2]||!range.slice(1).every(valid))throw new Error('Invalid date range: '+value)
  return {field,since:range[1],until:range[2]}
 }))
 const novelty=read('--novelty')[0]?.toUpperCase()
 if(novelty&&!['NEW','OLD','UNKNOWN'].includes(novelty))throw new Error('Invalid novelty filter')
 return {timezone,reference,today,dates,novelty}
}
export function applyReportFilters(records:any[],filters:ReturnType<typeof parseReportFilters>){
 return records.filter(row=>(!filters.novelty||row.discoveryStatus===filters.novelty)&&filters.dates.every(({field,unknown,since,until})=>{
  const day=calendarDay(row[field as DateField],filters.timezone)??(field==='datePosted'?row.datePostedApproximate:null)
  return unknown?!day:Boolean(day&&since&&until&&day>=since&&day<=until)
 }))
}
