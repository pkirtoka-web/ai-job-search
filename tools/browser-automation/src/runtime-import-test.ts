import { BrowserManager, BrowserAutomationError } from "./browser-manager.ts"
import { HhBrowserAdapter, LinkedInBrowserAdapter } from "./adapters.ts"
import { canonicalizeUrl, cleanText, deduplicate, jsonLd, makeProvenance, parseSalary } from "./extraction.ts"
import { validateCliArgs } from "./run-adapter.ts"
import type { BrowserSource, BrowserState, SearchRequest, UnifiedVacancy } from "./model.ts"

for (const value of [BrowserManager, BrowserAutomationError, HhBrowserAdapter, LinkedInBrowserAdapter, canonicalizeUrl, cleanText, deduplicate, jsonLd, makeProvenance, parseSalary, validateCliArgs]) {
  if (!value) throw new Error("Runtime import was undefined")
}
validateCliArgs("hh")
validateCliArgs("linkedin")
const _types: [BrowserSource, BrowserState, SearchRequest, UnifiedVacancy | undefined] = ["hh", "READY", { query: "fixture" }, undefined]
void _types
console.log("Node runtime imports OK: manager, extraction, HH adapter, LinkedIn adapter, CLI entry")
