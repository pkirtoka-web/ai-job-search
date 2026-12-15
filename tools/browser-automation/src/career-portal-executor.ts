import type { ChromeDevToolsMcpClient } from "./mcp-client.ts"
import { classifyRole } from "./extraction.ts"

export type RawCareerCard = { rawCardId: string; sourceId: string; portalId: string; queryId: string; runId: string; originalTitle: string; vacancyUrl: string | null; rawCardText: string; observedAt: string }
export type PortalConfig = { sourceId: string; portalId: string; companyName: string; url: string; searchInput?: string; searchSubmit?: string; cardSelector: string; titleSelector?: string }
export type PortalExecution = { config: PortalConfig; runId: string; actualUrlOpened: string; finalUrl: string; pageTitle: string; executedQueries: string[]; skippedQueries: string[]; rawCards: RawCareerCard[]; detailPages: Array<{ url: string; originalDescription: string; observedAt: string }>; status: string; errors: string[] }

export class CareerPortalExecutor {
  private readonly browser: ChromeDevToolsMcpClient
  private readonly persist: (cards: RawCareerCard[]) => Promise<void>
  constructor(browser: ChromeDevToolsMcpClient, persist: (cards: RawCareerCard[]) => Promise<void>) { this.browser = browser; this.persist = persist }
  async execute(config: PortalConfig, runId: string, queries: string[], maxDetails = 1): Promise<PortalExecution> {
    const pageResult = await this.browser.newPage(config.url, false)
    const pageId = Number(pageResult?.pageId ?? pageResult?.id ?? JSON.stringify(pageResult).match(/(?:\\n|^)(\d+):[^\n]*?\[selected\]/)?.[1])
    if (!Number.isFinite(pageId)) throw new Error(`MCP new_page did not return a page id for ${config.companyName}`)
    const executedQueries: string[] = [], rawCards: RawCareerCard[] = [], detailPages: PortalExecution["detailPages"] = [], errors: string[] = []
    try {
      for (const query of queries) {
        const snapshot = await this.browser.takeSnapshot(pageId)
        const uid = config.searchInput ? this.findUid(snapshot, config.searchInput) : undefined
        if (uid) { await this.browser.fill(pageId, uid, query); if (config.searchSubmit) { const submitUid = this.findUid(snapshot, config.searchSubmit); if (submitUid) await this.browser.click(pageId, submitUid) }; executedQueries.push(query) }
        else if (executedQueries.length === 0) executedQueries.push("DOM_FILTER")
        const extracted = await this.extractCards(pageId, config, query, runId)
        rawCards.push(...extracted)
        if (extracted.length || !uid) break
      }
      await this.persist(rawCards)
      for (const card of rawCards.filter(card => classifyRole(card.originalTitle) !== "REJECTED").slice(0, maxDetails)) {
        if (!card.vacancyUrl) continue
        const detailTab = await this.browser.newPage(card.vacancyUrl, false); const detailId = Number(detailTab?.pageId ?? detailTab?.id ?? JSON.stringify(detailTab).match(/(?:\\n|^)(\d+):[^\n]*?\[selected\]/)?.[1]); if (!Number.isFinite(detailId)) continue
        const body = await this.browser.evaluateScript(detailId, "() => document.body.innerText || ''")
        detailPages.push({ url: card.vacancyUrl, originalDescription: this.text(body), observedAt: new Date().toISOString() }); await this.browser.closeOwnedPage(detailId)
      }
      return { config, runId, actualUrlOpened: config.url, finalUrl: config.url, pageTitle: "", executedQueries, skippedQueries: queries.filter(query => !executedQueries.includes(query)), rawCards, detailPages, status: rawCards.length ? "SEARCHED_WITH_RESULTS" : "SEARCHED_NO_MATCH", errors }
    } catch (error) { errors.push(error instanceof Error ? error.message : String(error)); return { config, runId, actualUrlOpened: config.url, finalUrl: config.url, pageTitle: "", executedQueries, skippedQueries: queries.filter(query => !executedQueries.includes(query)), rawCards, detailPages, status: "FAILED", errors } }
  }
  private findUid(snapshot: any, needle: string): string | undefined { const text = JSON.stringify(snapshot); const match = text.match(new RegExp(`(uid=[^ ]+)[^\\n]*${needle.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&")}`, "i")); return match?.[1]?.replace(/^uid=/, "") }
  private async extractCards(pageId: number, config: PortalConfig, queryId: string, runId: string): Promise<RawCareerCard[]> { const result = await this.browser.evaluateScript(pageId, `() => JSON.stringify(Array.from(document.querySelectorAll(${JSON.stringify(config.cardSelector)})).map((el,i)=>{const a=el.matches('a')?el:el.querySelector('a');return {title:(el.querySelector(${JSON.stringify(config.titleSelector ?? 'h2,h3,[data-title]')})?.textContent||el.textContent||'').trim(),url:a?.href||null,raw:(el.textContent||'').trim(),i}}))`); const rows = JSON.parse(this.text(result) || "[]") as Array<{ title: string; url: string | null; raw: string; i?: number }>; return rows.filter(row => row.title || row.raw).map((row, index) => ({ rawCardId: `${runId}:${config.sourceId}:${queryId}:${row.i ?? index}`, sourceId: config.sourceId, portalId: config.portalId, queryId, runId, originalTitle: row.title, vacancyUrl: row.url, rawCardText: row.raw, observedAt: new Date().toISOString() })) }
  private text(value: any): string { const block = value?.content?.find?.((x: any) => x.type === "text")?.text ?? value?.result ?? value ?? ""; const match = String(block).match(/```(?:json)?\s*([\s\S]*?)\s*```/); const parsed = match ? match[1] : String(block); try { const value = JSON.parse(parsed); return typeof value === "string" ? value : JSON.stringify(value) } catch { return parsed } }
}
