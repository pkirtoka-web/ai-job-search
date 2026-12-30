import {randomUUID} from 'node:crypto'
export const MAX_CONCURRENT_SOURCES=1, MAX_AGENT_TABS=2, MAX_LISTING_TABS=1, MAX_DETAIL_TABS=1
type Purpose='listing'|'detail'
export function pageIds(r:any):number[]{
 if(r?.isError)throw Error('list_pages failed')
 const array=Array.isArray(r)?r:r?.pages
 if(array)return array.map((p:any)=>Number(p.pageId??p.id??p))
 const lines=r?.content?.map((c:any)=>c.text).join('\n')??''
 const ids=Array.from(String(lines).matchAll(/^(\d+):/gm),m=>Number(m[1]))
 if(!ids.length)throw Error('Unrecognized list_pages')
 return ids
}
export class BrowserTabManager{
 client:any
 runId:string
 initial=new Set<number>()
 active=new Map<number,Purpose>()
 sourceId=''
 peak=0
 opened=0
 closed=0
 retries=0
 halted=false
 cancelled=false
 emit:(entry:any)=>void
 constructor(client:any,runId:string,emit:(entry:any)=>void=()=>undefined){
  this.client=client;this.runId=runId;this.emit=emit
 }
 log(event:string,data:any={}){
  this.emit({runId:this.runId,sourceId:this.sourceId,event,at:new Date().toISOString(),owned:this.active.size,...data})
 }
 async start(){
  this.initial=new Set(pageIds(await this.client.listPages()))
  this.log('baseline',{pageIds:[...this.initial]})
 }
 check(){
  if(this.halted)throw Error('CLEANUP_UNVERIFIED')
  if(this.cancelled)throw Error('CANCELLED')
 }
 async open(url:string,purpose:Purpose){
  this.check()
  if(this.active.size>=MAX_AGENT_TABS||[...this.active.values()].includes(purpose))throw Error('TAB_LIMIT')
  const marker='about:blank#'+randomUUID()
  const staged=!!this.client.callTool
  const before=staged?[]:pageIds(await this.client.listPages())
  let pageId:number
  try{
   const result=await this.client.newPage(staged?marker:url,false)
   const text=result?.content?.map((v:any)=>v.text).join('\n')??''
   const row=String(text).split('\n').find(l=>staged?l.includes(marker):l.includes('[selected]'))
   pageId=Number(result?.pageId??result?.id??row?.match(/^(\d+):/)?.[1])
   if(!Number.isSafeInteger(pageId)||this.initial.has(pageId)||this.active.has(pageId))throw Error('Unconfirmed page owner')
  }catch(error){
   if(!staged){
    let unchanged=false
    try{unchanged=JSON.stringify(before)===JSON.stringify(pageIds(await this.client.listPages()))}
    catch(check){this.log('verifyError',{error:String(check)})}
    if(unchanged)throw error
   }else{
    // A lost new_page reply can still leave our exact non-reusable marker.
    try{
     const inventory=await this.client.listPages()
     const match=inventory?.content?.flatMap((c:any)=>String(c.text).split('\n')).find((l:string)=>l.includes(marker))
     const recovered=Number(match?.match(/^(\d+):/)?.[1])
     if(Number.isSafeInteger(recovered)&&!this.initial.has(recovered)&&!this.active.has(recovered)){
      this.active.set(recovered,purpose);this.opened++;this.peak=Math.max(this.peak,this.active.size)
      this.log('opened',{pageId:recovered,purpose,createdAt:new Date().toISOString(),recovered:true})
      await this.close(recovered)
     }else this.halted=true
    }catch(check){this.halted=true;this.log('verifyError',{error:String(check)})}
    if(!this.halted)throw error
   }
   this.halted=true;this.log('CLEANUP_UNVERIFIED',{reason:String(error)});throw error
  }
  this.active.set(pageId,purpose);this.opened++;this.peak=Math.max(this.peak,this.active.size)
  try{
   this.log('opened',{pageId,purpose,createdAt:new Date().toISOString()})
   this.check()
   if(staged)await this.client.navigatePage(pageId,url,18000)
   this.check()
   return pageId
  }catch(error){await this.close(pageId);throw error}
 }
 async close(pageId:number){
  if(!this.active.has(pageId)||this.initial.has(pageId))throw Error('Ownership not established')
  for(let attempt=1;attempt<=3;attempt++){
   try{
    const response=await this.client.closeOwnedPage(pageId)
    if(response?.isError)throw Error('close_page error')
   }catch(error){this.retries++;this.log('closeError',{pageId,attempt,error:String(error)})}
   try{
    if(!pageIds(await this.client.listPages()).includes(pageId)){
     this.active.delete(pageId);this.closed++;this.log('closed',{pageId,attempt});return
    }
    throw Error('page still open')
   }catch(error){this.retries++;this.log('verifyError',{pageId,attempt,error:String(error)})}
  }
  this.halted=true;this.log('CLEANUP_UNVERIFIED',{pageId});throw Error('CLEANUP_UNVERIFIED')
 }
 async cleanup(){
  const failures=[]
  for(const id of [...this.active.keys()].reverse()){
   try{await this.close(id)}catch(error){failures.push(error)}
  }
  if(failures.length)throw new AggregateError(failures,'CLEANUP_UNVERIFIED')
 }
 async listing(url:string){
  await this.cleanup()
  return this.open(url,'listing')
 }
 async detail<T>(url:string,read:(id:number)=>Promise<T>){
  const id=await this.open(url,'detail')
  try{return await read(id)}finally{await this.close(id)}
 }
 metrics(){
  return {agentOwnedTabs:this.active.size,peakAgentOwnedTabs:this.peak,openedTabs:this.opened,closedTabs:this.closed,
   remainingAgentOwnedTabs:this.active.size,cleanupErrors:this.retries,unhandledCleanupErrors:this.halted?1:0,
   cleanupStatus:this.halted?'CLEANUP_UNVERIFIED':this.active.size?'IN_PROGRESS':'VERIFIED'}
 }
}
