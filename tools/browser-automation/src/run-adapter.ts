import { BrowserManager } from "./browser-manager.ts"
import { HhBrowserAdapter, LinkedInBrowserAdapter } from "./adapters.ts"
import { resolveLinkedInLocations } from "./linkedin-geography.ts"
import { runUnifiedSearch } from "./orchestrator.ts"

export function validateCliArgs(source: string | undefined): asserts source is "hh" | "linkedin" {
  if (source !== "hh" && source !== "linkedin") throw new Error("Usage: npm.cmd run browser:hh | npm.cmd run browser:linkedin")
}

export async function main(source = process.argv[2]): Promise<void> {
  if (source === "unified") {
    const manager = new BrowserManager({ headless: process.argv.includes("--headless") })
    try { console.log(JSON.stringify(await runUnifiedSearch({ query: process.env.BROWSER_QUERY ?? "CTO", location: process.env.BROWSER_LOCATION, linkedinLocations: resolveLinkedInLocations(process.env.LINKEDIN_JOB_LOCATIONS), maxPages: 2, maxCards: 5, maxDetails: 5, channels: ["HH", "LINKEDIN_JOBS"] }, manager), null, 2)) } finally { await manager.close() }
    return
  }
  validateCliArgs(source)
  const manager = new BrowserManager({ headless: process.argv.includes("--headless") })
  try {
    const adapter = source === "hh" ? new HhBrowserAdapter({ manager }) : new LinkedInBrowserAdapter({ manager })
    const results = await adapter.search({ query: process.env.BROWSER_QUERY ?? "AI Engineer", location: process.env.BROWSER_LOCATION, ...(source === "linkedin" ? { linkedinLocations: resolveLinkedInLocations(process.env.LINKEDIN_JOB_LOCATIONS) } : {}), maxPages: 2, maxCards: 5, maxDetails: 5 })
    console.log(JSON.stringify({ state: manager.state, count: results.length, observability: adapter.lastObservability, results }, null, 2))
  } finally { await manager.close() }
}

if (process.argv[1] && new URL(import.meta.url).pathname.endsWith(process.argv[1].replaceAll("\\", "/").split("/").pop()!)) {
  await main()
}
