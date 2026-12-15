import { BrowserManager } from "./browser-manager.ts"

const started = Date.now()
const manager = new BrowserManager({ headless: true, executablePath: "C:\\does-not-exist\\chromium.exe", navigationTimeoutMs: 500 })
try {
  await manager.start("hh")
  throw new Error("Expected Chromium launch failure")
} catch (error) {
  if (!(error instanceof Error) || !error.message.includes("Chromium launch failed")) throw error
  const elapsed = Date.now() - started
  if (elapsed > 30_000) throw new Error(`Launch failure exceeded bounded timeout: ${elapsed}ms`)
  console.log(`Timeout/fail-fast test OK (${elapsed}ms)`)
} finally { await manager.close() }
