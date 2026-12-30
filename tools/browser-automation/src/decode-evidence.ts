export function decodeEvidence(value:any):any {
 if(!value)return null
 const text=typeof value==='string'?value:value.content?.find((c:any)=>c.type==='text')?.text
 if(!text)return value
 // Chrome DevTools may wrap evaluate_script results in a per-call untrusted-data tag.
 const wrapped=text.match(/<(untrusted-data-[\w-]+)>\s*([\s\S]*?)\s*<\/\1>/)?.[2]
 const body=wrapped??text.match(/```(?:json)?\s*([\s\S]*?)\s*```/)?.[1]??text
 try{return JSON.parse(body)}catch{return text}
}
