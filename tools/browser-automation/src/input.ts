import { access, readFile, readdir } from "node:fs/promises"
import { existsSync } from 'node:fs'
import { constants } from "node:fs"
import { extname, isAbsolute, resolve } from "node:path"

export type SearchInput = { query?: string; location?: string; linkedinLocations?: string[] | string; channels?: string[]; maxPages?: number; maxSearchPages?: number; maxCards?: number; maxDetails?: number; maxFeedScrolls?: number }
export async function loadSearchInput(filePath: string, root=resolve(import.meta.dirname,"../../..")): Promise<{ path: string; format: string; parameters: SearchInput }> {
  let path = isAbsolute(filePath) ? filePath : /^source\.txt$/i.test(filePath)
    ? resolve(root,'job_scraper','Source.txt') : resolve(root,filePath)
  if(!isAbsolute(filePath)&&!existsSync(path)&&!/^source\.txt$/i.test(filePath)) path=resolve(root,'job_scraper',filePath)
  try {
  if(!existsSync(path)){
    const dir=resolve(path,'..')
    const name=(await readdir(dir)).find(f=>resolve(dir,f).toLowerCase()===path.toLowerCase())
    if(name)path=resolve(dir,name)
  }
  await access(path,constants.R_OK)
  const format=extname(path).toLowerCase()
  const raw=new TextDecoder('utf8',{fatal:true}).decode(await readFile(path))
  let parameters: SearchInput
  if (format === ".json") parameters = JSON.parse(raw) as SearchInput
  else if ([".txt", ".md"].includes(format)) {
    parameters = {}
    for (const line of raw.split(/\r?\n/)) {
      const match = line.match(/^\s*(query|location|linkedinLocations|channels|maxPages|maxSearchPages|maxCards|maxDetails|maxFeedScrolls)\s*[:=]\s*(.*?)\s*$/i)
      if (!match) continue
      const key = /^linkedinlocations$/i.test(match[1]) ? "linkedinLocations" :
        /^maxfeedscrolls$/i.test(match[1]) ? "maxFeedScrolls" : match[1] as keyof SearchInput
      const value = match[2]
      if (key === "channels") parameters.channels = value.split(/[,\s]+/).filter(Boolean)
      else if (["maxPages", "maxSearchPages", "maxCards", "maxDetails", "maxFeedScrolls"].includes(key)) (parameters as any)[key] = Number(value)
      else (parameters as any)[key] = value
    }
    const roles=raw.match(/^\s*вакансии\s+(.+)$/im)
    if(roles&&!parameters.query) parameters.query=roles[1].trim()
    if (!parameters.query) {
      if (/\bCTO\b/i.test(raw) || /\bCIO\b/i.test(raw) || /\bCDTO\b/i.test(raw)) parameters.query = "CTO CIO CDTO Head of Engineering Head of Technology"
    }
  } else throw new Error(`Unsupported search input format: ${format || "none"}`)
  if (!parameters || typeof parameters !== "object") throw new Error("Search input must be an object")
  return { path, format, parameters }
  }catch(error){throw Error(`SOURCE_FILE_ERROR ${path} ${error}`)}
}
