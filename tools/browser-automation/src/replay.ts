import { readFile, writeFile } from "node:fs/promises"
import { canonicalizeVacancyUrl, cleanText, enrichSemantics, htmlToText } from "./extraction.ts"
import type { RelevanceState, UnifiedVacancy } from "./model.ts"

function semanticRelevance(title: string, semantic: ReturnType<typeof enrichSemantics>): RelevanceState {
  if (semantic.function === "Vehicle Maintenance" || semantic.industry === "Automotive") return "REJECTED"
  if (/(cto|cio|cdto|технический директор|директор по|head|chief|vp)/i.test(title) && (semantic.industry || semantic.function)) return "MATCH"
  if (/(cto|cio|cdto|технический директор|директор по|head|chief|vp)/i.test(title)) return "POSSIBLE_MATCH"
  return "UNKNOWN"
}

export function replayRecord(input: any): UnifiedVacancy {
  const source = input.source ?? "hh"
  const url = input.resolvedUrl ?? input.originalUrl ?? input.canonicalUrl
  const identity = canonicalizeVacancyUrl(source, url)
  const descriptionHtml = input.descriptionHtml ?? ""
  const descriptionText = htmlToText(descriptionHtml) || cleanText(input.descriptionText ?? input.description ?? "")
  const semantic = enrichSemantics(descriptionText, descriptionHtml, source, url)
  const warnings = [...(input.warnings ?? []), ...semantic.warnings]
  if (!input.datePosted) warnings.push("datePosted was absent in recovered live JSON; not inferred")
  if (!input.employmentType) warnings.push("employmentType was absent in recovered live JSON; not inferred")
  const evidence = (value: string | undefined) => value ? { source, url, method: "replay-description", evidence: value.slice(0, 280), capturedAt: new Date().toISOString() } : undefined
  const provenance = { title: evidence(input.title)!, description: evidence(descriptionText)!, semantic: evidence(descriptionText)! }
  return { ...input, source, sourceId: identity.sourceId ?? input.sourceId, vacancyKey: identity.vacancyKey, canonicalUrl: identity.canonicalUrl, originalUrl: input.originalUrl ?? url, resolvedUrl: input.resolvedUrl ?? url, descriptionHtml, descriptionText, description: descriptionText, seniority: semantic.seniority ?? input.seniority, function: semantic.function, jobFunction: semantic.function, industry: semantic.industry, technicalSkills: semantic.skills, skills: semantic.skills, managementSkills: semantic.managementSkills, languages: semantic.languages, languageRequirements: semantic.languageRequirements, requiredExperience: semantic.experience, experience: semantic.experience, mandatoryRequirements: semantic.mandatoryRequirements, preferredRequirements: semantic.preferredRequirements, remotePolicy: semantic.remotePolicy, functionalRelevance: semanticRelevance(input.title, semantic), relevance: semanticRelevance(input.title, semantic), datePosted: input.datePosted, employmentType: input.employmentType, provenance, warnings, validationErrors: validateRecord(input.title, semantic, descriptionText) }
}

export function validateRecord(title: string, semantic: ReturnType<typeof enrichSemantics>, text: string): string[] {
  const errors: string[] = []
  if (semantic.industry === "Automotive" && semantic.function !== "Vehicle Maintenance") errors.push("industry/function contradiction")
  if (semantic.function === "Vehicle Maintenance" && /(fintech|payments|pci dss|cto)/i.test(text) && !/vehicle|автопарк|механик|автомобильн/i.test(text)) errors.push("vehicle classification lacks automotive evidence")
  if (!title || !text) errors.push("missing title or description")
  return errors
}

export async function replayFile(inputPath: string, outputPath: string): Promise<any> {
  const input = JSON.parse(await readFile(inputPath, "utf8"))
  const results = (input.results ?? []).map(replayRecord)
  const output = { ...input, results, observability: { ...input.observability, vacanciesReturned: results.length, validationErrors: results.reduce((n: number, item: any) => n + item.validationErrors.length, 0) } }
  await writeFile(outputPath, JSON.stringify(output, null, 2), { encoding: "utf8" })
  return output
}
