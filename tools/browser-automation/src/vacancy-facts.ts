const requirementsHeading = /^(?:mandatory qualifications|what makes you a great fit|必須要件|key qualifications|qualifications(?:\s*\/\s*requirements)?|(?:minimum|required) qualifications|what (?:you bring|we(?:['’]re| are) looking for|we expect)|who we are looking for|requirements|mitä edellytämme|edellytämme sinulta|для нас ценно|кого ищем|мы жд[её]м,? что вы|мы ожидаем|что для нас важно|что нужно знать|что нужно для этой работы|что мы ожидаем от вас|вы нам подходите, если|что мы жд[её]м от кандидата|требования)\s*:?\s*(.*)$/iu
const stopHeading = /^(?:work environment|desired qualifications|our ways of working|our benefits|benefits|what we offer|what you'll do|how to apply|ai osana tehtävääsi|tarjoamme sinulle|что мы предлагаем|мы предлагаем|условия|задайте вопрос работодателю)\b|^(?:働く環境|歓迎要件|勤務地|когда ты с нами|что мы предлагаем|мы предлагаем|условия|задайте вопрос работодателю)[:\s]*$/iu
const preferred = /preferred|desirable|nice to have|significant advantage|merkittävä etu|будет преимуществом|желательно|плюсом/iu
export function vacancyFacts(r:any){
 const description=String(r.descriptionRaw??r.descriptionText??r.description??'')
 if(!description)return r
 const parts=description.split(/(?:^|\n)\s*About the job\s*(?:\n|$)/i)
 const body=parts.at(-1)??description
 const header=(parts.length>1?parts[0]:description.split('\n').slice(0,12).join('\n'))
 const lines=body.replace(/\s+(Mandatory Qualifications:|Desired Qualifications:|Position Details|Key Responsibilities|Work Environment)\s+/g,'\n$1\n').replace(/\s+-\s+(?=[A-Z])/g,'\n').replace(/\s*(業務内容|必須要件|歓迎要件|働く環境|勤務地)\s*/g,'\n$1\n').replace(/ ・/g,'\n').split('\n').map(l=>l.trim().replace(/^[*•]\s+/,'')).filter(Boolean)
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
 const workLine=body.split('\n').find(l=>/^\s*(?:в офисе|удал[её]нно|гибрид|on[- ]site|hybrid|remote)\s*$/i.test(l)||/формат работы:/i.test(l))
 const cardFormat=r.rawCardText?.match(/, (Офисный|Гибридный|Удал[её]нный)/i)?.[1]
 const headerFormat=workLine?(/hybrid|гибрид/i.test(workLine)?'hybrid':/remote|удал[её]н/i.test(workLine)?'remote':/on[- ]site|офис/i.test(workLine)?'onsite':null):cardFormat?(/офис/i.test(cardFormat)?'onsite':/гибрид/i.test(cardFormat)?'hybrid':'remote'):null
 const bodyFormat=/from one of our offices or remote/i.test(body)?'office or remote':/гибридн\p{L}* формат|\bhybrid work(?:ing)?\b/iu.test(body)?'hybrid':null
 const relative=header.match(/\b\d+\s+(?:hour|day|week)s? ago\b/i)?.[0]
 const responsibilities:string[]=[]
 let duties=false
 for(const line of lines){
  const heading=line.match(/^(?:position details|key responsibilities|業務内容|challenges that await you|your responsibilities|responsibilities|what you['’]ll do|what you will do|с нами ты будешь|задачи|чем предстоит заниматься|чем нужно будет заниматься|обязанности|какие задачи вас ждут|что предстоит делать|вам предстоит)\s*:?\s*$/iu)
  if(heading){duties=true;continue}
  if(requirementsHeading.test(line)||stopHeading.test(line))duties=false
  if(duties)responsibilities.push(line)
 }
 const stack=[...new Set(body.match(/\b(?:Python|JavaScript|Java|TypeScript|Go|Rust|C#|SQL|PostgreSQL|Kafka|Docker|Kubernetes|AWS|Azure|GCP|React|Linux|Spark|Hadoop|Redis|Git|Terraform|CI\/CD)\b/gi)||[])]
 if(!required.length)required.push(...lines.filter(l=>/^(разрабатывали на|умеете |понимаете,|имеете опыт|знаете |владеете )/i.test(l)))
 if(!responsibilities.length)responsibilities.push(...lines.filter(l=>/^(разработка |интеграция |развитие |вам предстоит |вы будете )/i.test(l)))
 const posted=body.match(/Дата публикации\s+(\d{2})\.(\d{2})\.(\d{4})/)
 const cardLocation=body.match(/^Локация\s*\n([^\n]+)/im)?.[1]||r.rawCardText?.match(/^Location:\s*(.+)$/im)?.[1]||r.rawCardText?.match(/\n([^\n,]+), (?:Офисный|Гибридный|Удал[её]нный)/i)?.[1]
 const must=[...new Set([...required,...explicitGates])]
 return {...r,location:r.location||cardLocation||null,descriptionRaw:description,datePosted:r.datePosted||(posted?[posted[3],posted[2],posted[1]].join("-"):null),
  ...(headerFormat||bodyFormat?{remotePolicy:headerFormat&&bodyFormat&&headerFormat!==bodyFormat?'unknown':headerFormat??bodyFormat,workFormatEvidence:{header:workLine??null,description:bodyFormat,conflict:!!(headerFormat&&bodyFormat&&headerFormat!==bodyFormat)}}:{}),
  ...(r.employmentType?{}:/^\s*(?:Full-time|Полная занятость)\s*$/im.test(header)?{employmentType:'FULL_TIME'}:{}),
  ...(/on-demand retail platform|convenience retail market/i.test(body)?{industry:'Retail / E-commerce',function:'Technology / Product',jobFunction:'Technology / Product'}:{}),
  publicationDateRaw:r.publicationDateRaw??relative??null,
  responsibilities:responsibilities.length?responsibilities:r.responsibilities,technologyStack:stack,requiredSkills:r.requiredSkills??stack.filter(t=>must.some(l=>l.includes(t))),requirements:must.length?must:r.requirements??[],mandatoryRequirements:must,preferredRequirements:optional,
  mandatoryRequirementsStatus:must.length?'NEEDS_VERIFICATION':'UNKNOWN',
  mandatoryRequirementConflicts:[...(r.mandatoryRequirementConflicts??[])],
  unverifiedHardRequirements:explicitGates,
  applicationReadiness:'NEEDS_REVIEW'
 }
}
