const requirementsHeading = /^(?:key qualifications|qualifications(?:\s*\/\s*requirements)?|(?:minimum|required) qualifications|what (?:you bring|we(?:['’]re| are) looking for|we expect)|who we are looking for|requirements|mitä edellytämme|edellytämme sinulta|кого ищем|что мы жд[её]м от кандидата|требования)\s*:?\s*(.*)$/iu
const stopHeading = /^(?:benefits|what we offer|what you'll do|how to apply|ai osana tehtävääsi|tarjoamme sinulle|что мы предлагаем|мы предлагаем|условия|задайте вопрос работодателю)\b|^(?:что мы предлагаем|мы предлагаем|условия|задайте вопрос работодателю)[:\s]*$/iu
const preferred = /preferred|desirable|nice to have|significant advantage|merkittävä etu|будет преимуществом|желательно|плюсом/iu
export function vacancyFacts(r:any){
 const description=String(r.descriptionRaw??r.descriptionText??r.description??'')
 if(!description)return r
 const parts=description.split(/(?:^|\n)\s*About the job\s*(?:\n|$)/i)
 const body=parts.at(-1)??description
 const header=(parts.length>1?parts[0]:description.split('\n').slice(0,12).join('\n'))
 const lines=body.split('\n').map(l=>l.trim().replace(/^[*•]\s+/,'')).filter(Boolean)
 let inRequirements=false
 const required:string[]=[], optional:string[]=[]
 for(const line of lines){
  if(stopHeading.test(line)){if(inRequirements)break;continue}
  const heading=line.match(requirementsHeading)
  if(heading){inRequirements=true;if(heading[1])required.push(heading[1]);continue}
  if(inRequirements&&preferred.test(line))optional.push(line)
  else if(inRequirements)required.push(line)
 }
 const explicitGates=lines.filter(l=>/\b(?:capital commitment|invest(?:ing)? capital|capital investment)\b|собственн\p{L}*\s+LLM|(?:MRR|регулярн\p{L}* выручк\p{L}*)[^\n]*(?:\$1\s*(?:m|million|млн)|1\s+млн)/iu.test(l)&&!preferred.test(l))
 const workLine=header.split('\n').find(l=>/^\s*(?:on[- ]site|hybrid|remote)\s*$/i.test(l)||/формат работы:/i.test(l))
 const headerFormat=workLine?(/hybrid|гибрид/i.test(workLine)?'hybrid':/remote|удал[её]н/i.test(workLine)?'remote':'onsite'):null
 const bodyFormat=/гибридн\p{L}* формат|\bhybrid work(?:ing)?\b/iu.test(body)?'hybrid':null
 const relative=header.match(/\b\d+\s+(?:hour|day|week)s? ago\b/i)?.[0]
 const must=[...new Set([...required,...explicitGates])]
 return {...r,descriptionRaw:description,
  ...(headerFormat||bodyFormat?{remotePolicy:headerFormat&&bodyFormat&&headerFormat!==bodyFormat?'unknown':headerFormat??bodyFormat,workFormatEvidence:{header:workLine??null,description:bodyFormat,conflict:!!(headerFormat&&bodyFormat&&headerFormat!==bodyFormat)}}:{}),
  ...(r.employmentType?{}:/^\s*(?:Full-time|Полная занятость)\s*$/im.test(header)?{employmentType:'FULL_TIME'}:{}),
  ...(/on-demand retail platform|convenience retail market/i.test(body)?{industry:'Retail / E-commerce',function:'Technology / Product',jobFunction:'Technology / Product'}:{}),
  publicationDateRaw:r.publicationDateRaw??relative??null,
  requirements:must,mandatoryRequirements:must,preferredRequirements:optional,
  mandatoryRequirementsStatus:must.length?'NEEDS_VERIFICATION':'UNKNOWN',
  mandatoryRequirementConflicts:[...(r.mandatoryRequirementConflicts??[])],
  unverifiedHardRequirements:explicitGates,
  applicationReadiness:'NEEDS_REVIEW'
 }
}
