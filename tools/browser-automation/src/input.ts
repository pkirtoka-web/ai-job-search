import { access, readFile } from "node:fs/promises"
import { existsSync } from 'node:fs'
import { constants } from "node:fs"
import { extname, isAbsolute, resolve } from "node:path"

export type SearchInput = { query?: string; location?: string; linkedinLocations?: string[] | string; channels?: string[]; maxPages?: number; maxSearchPages?: number; maxCards?: number; maxDetails?: number }
export async function loadSearchInput(filePath: string): Promise<{ path: string; format: string; parameters: SearchInput }> {
  const requested = isAbsolute(filePath) ? filePath : resolve(process.cwd(), filePath)
  const path = existsSync(requested) ? requested : resolve(process.cwd().endsWith('browser-automation')?resolve(process.cwd(),'../..'):process.cwd(),'job_scraper',filePath)
  await access(path, constants.R_OK)
  const format = extname(path).toLowerCase()
  const raw = await readFile(path, "utf8")
  let parameters: SearchInput
  if (format === ".json") parameters = JSON.parse(raw) as SearchInput
  else if ([".txt", ".md"].includes(format)) {
    parameters = {}
    for (const line of raw.split(/\r?\n/)) {
      const match = line.match(/^\s*(query|location|linkedinLocations|channels|maxPages|maxSearchPages|maxCards|maxDetails)\s*[:=]\s*(.*?)\s*$/i)
      if (!match) continue
      const key = match[1].toLowerCase() === "linkedinlocations" ? "linkedinLocations" : match[1] as keyof SearchInput
      const value = match[2]
      if (key === "channels") parameters.channels = value.split(/[,\s]+/).filter(Boolean)
      else if (["maxPages", "maxSearchPages", "maxCards", "maxDetails"].includes(key)) (parameters as any)[key] = Number(value)
      else (parameters as any)[key] = value
    }
    if (!parameters.query) {
      if (/\bCTO\b/i.test(raw) || /\bCIO\b/i.test(raw) || /\bCDTO\b/i.test(raw)) parameters.query = "CTO CIO CDTO Head of Engineering Head of Technology"
    }
  } else throw new Error(`Unsupported search input format: ${format || "none"}`)
  if (!parameters || typeof parameters !== "object") throw new Error("Search input must be an object")
  return { path, format, parameters }
}
