import {createInterface} from 'node:readline'
import {ChromeDevToolsMcpClient} from './mcp-client.ts'

// Connected host protocol, no browser process or socket. Read each @ line
// up to !RPC!, concatenate its base64 payload and decode UTF-8 JSON
// {id,name,args}. Dispatch to the same Chrome DevTools session. Return one
// base64 line encoding {id,result} or {id,error}. Forward only inventory
// IDs and the newly tagged page, never persist unrelated titles or URLs.
export function connectedClient(){
 const input=process.stdin
 if(input.isTTY)input.setRawMode(true)
 const lines=createInterface({input,terminal:false,crlfDelay:Infinity})
 const stream=lines[Symbol.asyncIterator]()
 let seq=0
 return new ChromeDevToolsMcpClient({transport:{
  listTools:async()=>({tools:[]}),
  callTool:async(name,args)=>{
   const id=++seq
   const encoded=Buffer.from(JSON.stringify({id,name,args})).toString('base64')
   process.stdout.write('\n'+encoded.match(/.{1,60}/g)!.map(v=>'@'+v).join('\n')+'\n!RPC!\n')
   let timer:NodeJS.Timeout|undefined
   const deadline=new Promise<never>((_,reject)=>{
    timer=setTimeout(()=>reject(Error('MCP timeout')),210000)
   })
   const line=await Promise.race([stream.next(),deadline]).finally(()=>clearTimeout(timer))
   if(line.done)throw Error('MCP_UNAVAILABLE')
   const reply=JSON.parse(Buffer.from(line.value,'base64').toString())
   if(reply.id!==id)throw Error('MCP response order')
   if(reply.error)throw Error(reply.error)
   return reply.result
  }
 }})
}
