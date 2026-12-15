import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BrowserManager } from "./browser-manager.ts"
import { cleanText } from "./extraction.ts"

const dir = await mkdtemp(join(tmpdir(), "ai-job-browser-"))
const diagnostics = join(dir, "diagnostics")
const manager = new BrowserManager({ headless: true, dataDir: join(dir, "profiles"), navigationTimeoutMs: 10_000 })
try {
  const context = await manager.start("hh")
  const page = await context.newPage()
  await page.setContent('<main><h1>Fixture Engineer</h1><p>Remote role</p></main>')
  const text = cleanText(await page.locator("main").innerText())
  if (!text.includes("Fixture Engineer")) throw new Error("DOM extraction failed")
  await manager.capture(page, diagnostics, "fixture")
  await readFile(join(diagnostics, "fixture.html"), "utf8")
  await readFile(join(diagnostics, "fixture.png"))
  console.log("Fixture browser tests OK: DOM, screenshot, HTML snapshot, persistent context")
} finally {
  await manager.close()
  await rm(dir, { recursive: true, force: true })
}
