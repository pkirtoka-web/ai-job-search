import { chromium, type Browser, type BrowserContext, type Page } from "playwright"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { BrowserSource, BrowserState } from "./model.ts"

export class BrowserAutomationError extends Error {
  readonly state: Exclude<BrowserState, "READY" | "NAVIGATING" | "EXTRACTING" | "PAUSED_FOR_USER" | "COMPLETED">
  constructor(state: Exclude<BrowserState, "READY" | "NAVIGATING" | "EXTRACTING" | "PAUSED_FOR_USER" | "COMPLETED">, message: string) {
    super(message)
    this.state = state
    this.name = "BrowserAutomationError"
  }
}

export type BrowserManagerOptions = {
  dataDir?: string
  headless?: boolean
  executablePath?: string
  navigationTimeoutMs?: number
  actionTimeoutMs?: number
}

export class BrowserManager {
  private browser?: Browser
  private context?: BrowserContext
  private readonly options: Required<BrowserManagerOptions>
  state: BrowserState = "READY"

  constructor(options: BrowserManagerOptions = {}) {
    this.options = {
      dataDir: options.dataDir ?? join(process.cwd(), ".browser-data"),
      headless: options.headless ?? false,
      executablePath: options.executablePath ?? process.env.BROWSER_EXECUTABLE_PATH ?? "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      navigationTimeoutMs: options.navigationTimeoutMs ?? 30_000,
      actionTimeoutMs: options.actionTimeoutMs ?? 15_000,
    }
  }

  async start(source: BrowserSource): Promise<BrowserContext> {
    if (process.release.name !== "node" || Number(process.versions.node.split(".")[0]) < 24) {
      throw new BrowserAutomationError("FAILED", "Browser automation requires Node.js 24 or newer")
    }
    await mkdir(join(this.options.dataDir, source), { recursive: true })
    this.state = "NAVIGATING"
    try {
      this.context = await chromium.launchPersistentContext(join(this.options.dataDir, source), {
        headless: this.options.headless,
        viewport: { width: 1440, height: 1000 },
        acceptDownloads: false,
        timeout: Math.min(this.options.navigationTimeoutMs, 30_000),
        ...(this.options.executablePath ? { executablePath: this.options.executablePath } : {}),
      })
    } catch (error) {
      this.state = "FAILED"
      throw new BrowserAutomationError("FAILED", `Chromium launch failed: ${error instanceof Error ? error.message : String(error)}`)
    }
    this.context.setDefaultNavigationTimeout(this.options.navigationTimeoutMs)
    this.context.setDefaultTimeout(this.options.actionTimeoutMs)
    this.state = "READY"
    return this.context
  }

  async newPage(source: BrowserSource): Promise<Page> {
    if (!this.context) await this.start(source)
    const page = await this.context!.newPage()
    page.on("response", response => {
      if (response.status() === 429) this.state = "RATE_LIMITED"
      if ([401, 403].includes(response.status())) this.state = "ACCESS_DENIED"
    })
    return page
  }

  async capture(page: Page, directory: string, name: string): Promise<void> {
    await mkdir(directory, { recursive: true })
    await page.screenshot({ path: join(directory, `${name}.png`), fullPage: true })
    await writeFile(join(directory, `${name}.html`), await page.content(), "utf8")
  }

  async close(): Promise<void> {
    await this.context?.close()
    await this.browser?.close()
    this.context = undefined
    this.state = "READY"
  }
}
