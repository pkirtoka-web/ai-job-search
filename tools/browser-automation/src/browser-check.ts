import { BrowserManager } from "./browser-manager.ts"

const headless = process.argv.includes("--headless")
const manager = new BrowserManager({ headless, dataDir: process.env.BROWSER_TEST_DATA_DIR })
try {
  const context = await manager.start("hh")
  const page = await context.newPage()
  await page.setContent('<main><h1>Browser OK</h1></main>')
  console.log(`Browser OK (${headless ? "headless" : "headed"})`)
} finally {
  await manager.close()
}
