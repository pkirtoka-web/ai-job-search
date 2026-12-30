// Host-side adapter for the Codex tool environment, not a Node CLI.
// Start command-router.ts scrape with SCRAPE_CONNECTED=1 in a dedicated PTY.
// Store the initial exec_command response as 'rpc' and [] as 'liveIds'.
// Invoke relay() until the process exits. No stored page lists or DOM.
const relay = async(limit=100)=>{
const abc='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const enc=s=>{let v=0,n=0,r='';for(let ch of encodeURIComponent(s).replace(/%../g,m=>String.fromCharCode(parseInt(m.slice(1),16)))){v=v<<8|ch.charCodeAt(0);n+=8;while(n>=6){n-=6;r+=abc[v>>n&63]}}if(n)r+=abc[v<<(6-n)&63];return r}
const dec=s=>{let v=0,n=0,r='';for(let c of s){if(c=='=')break;v=v<<6|abc.indexOf(c);n+=6;if(n>=8){n-=8;r+='%'+(v>>n&255).toString(16).padStart(2,'0')}}return decodeURIComponent(r)}
let r=load("rpc"),ids=load("liveIds")||[],num=0
while(r.session_id&&num++<limit){
 let out=r.output.replace(/\x1b\[[\d;?]*[A-Za-z]/g,'')
 if(!out.includes('!RPC!')){let a=await tools.write_stdin({session_id:r.session_id,chars:'',yield_time_ms:5000,max_output_tokens:50000});a.output=r.output+a.output;r=a;store('rpc',r);num--;continue}
 let req
 try{req=JSON.parse(dec([...out.matchAll(/@([a-zA-Z0-9+/=]+)/g)].map(m=>m[1]).join('')))}catch(e){throw Error('Invalid MCP request framing')}
 let {name,args,id}=req,reply={id}
 try{
 if(!['list_pages','new_page','close_page','navigate_page','evaluate_script'].includes(name))throw Error('Unexpected RPC')
 if(args.pageId!=null&&!ids.includes(args.pageId))throw Error('Unowned page')
 if(name==='new_page'&&(!args.url.startsWith('about:blank#')||ids.length>=2))throw Error('Tab limit or invalid marker')
 if(name==='navigate_page'&&!/^https?:\/\//i.test(args.url))throw Error('Non-web navigation')
 let res=await tools['mcp__chrome_devtools__'+name](args)
 let s=res.content?.[0]?.text||''
 if(res.isError||s.startsWith("Error:"))throw Error(s.slice(0,200))
 if(name==='list_pages'){
 let pages=[...s.matchAll(/^(\d+):/gm)].map(m=>+m[1]);if(!pages.length)throw Error('No page inventory')
 ids=ids.filter(i=>pages.includes(i));reply.result=pages
 }else if(name==='new_page'){
 let pageId=+s.split('\n').find(l=>l.includes(args.url))?.match(/^(\d+):/)?.[1]
 if(!pageId)throw Error('No matching marker')
 ids.push(pageId);reply.result={pageId}
 }else if(name==='evaluate_script')reply.result={content:[{type:'text',text:s}]}
 else reply.result={}
 }catch(e){text([name,String(e)]);reply.error=String(e)}
 store("liveIds",ids)
 const msg=enc(JSON.stringify(reply))+'\r'
 r=await tools.write_stdin({session_id:r.session_id,chars:msg,yield_time_ms:150,max_output_tokens:50000})
 store('rpc',r)
}
if(!r.session_id)text([r.exit_code,r.output.slice(-400)])
}
