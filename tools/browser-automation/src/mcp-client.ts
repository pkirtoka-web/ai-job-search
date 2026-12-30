import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import type { ChildProcess } from "node:child_process"

export type McpTool = { name: string; description?: string; inputSchema?: Record<string, unknown> }
export type McpClientOptions = { command?: string; args?: string[]; env?: Record<string, string>; clientName?: string; clientVersion?: string; transport?: { listTools: () => Promise<any>; callTool: (name: string, args: Record<string, unknown>) => Promise<any> }; spawn?: (command: string, args: string[], options: any) => ChildProcess }

export class ChromeDevToolsMcpClient {
  private readonly options: McpClientOptions
  private client?: Client
  private transport?: StdioClientTransport
  private connected = false
  private tools = new Map<string, McpTool>()
  constructor(options: McpClientOptions = {}) { this.options = options }
  async connect(): Promise<void> {
    if (this.connected) return
    if (this.options.transport) { this.connected = true; await this.listTools(); return }
    const command = this.options.command ?? process.env.CHROME_DEVTOOLS_MCP_COMMAND ?? "npx"
    const args = this.options.args ?? (command === "npx" ? ["-y", "chrome-devtools-mcp@latest", "--autoConnect"] : ["--autoConnect"])
    this.client = new Client({ name: this.options.clientName ?? "ai-job-search", version: this.options.clientVersion ?? "1.0.0" }, { capabilities: {} })
    this.transport = new StdioClientTransport({ command, args, env: { ...process.env, ...this.options.env } as Record<string, string> })
    await this.client.connect(this.transport)
    this.connected = true
    await this.listTools()
  }
  async listTools(): Promise<McpTool[]> { const result = this.options.transport ? await this.options.transport.listTools() : await this.client!.listTools(); const tools = (result.tools ?? []) as McpTool[]; this.tools = new Map(tools.map(tool => [tool.name, tool])); return tools }
  getToolSchema(name: string): McpTool | undefined { return this.tools.get(name) }
  async callTool(name: string, args: Record<string, unknown> = {}): Promise<any> { if (!this.connected) await this.connect(); return this.options.transport ? this.options.transport.callTool(name, args) : this.client!.callTool({ name, arguments: args }) }
  private async call(names: string[], args: Record<string, unknown>): Promise<any> { const name = names.find(candidate => this.tools.has(candidate)) ?? names[0]; const result=await this.callTool(name, args); if(result?.isError)throw Error(String(result.content?.[0]?.text??name).slice(0,240)); return result }
  async listPages(): Promise<any> { return this.call(["list_pages"], {}) }
  async newPage(url: string, background = true): Promise<any> { return this.call(["new_page"], { url, background }) }
  async navigatePage(pageId: number, url: string, timeout = 30000): Promise<any> { return this.call(["navigate_page"], { pageId, url, type: "url", timeout }) }
  async takeSnapshot(pageId: number): Promise<any> { return this.call(["take_snapshot"], { pageId }) }
  async evaluateScript(pageId: number, fn: string): Promise<any> { return this.call(["evaluate_script"], { pageId, function: fn, format: "function" }) }
  async click(pageId: number, uid: string): Promise<any> { return this.call(["click"], { pageId, uid, includeSnapshot: false }) }
  async fill(pageId: number, uid: string, value: string): Promise<any> { return this.call(["fill"], { pageId, uid, value, includeSnapshot: false }) }
  async closeOwnedPage(pageId: number): Promise<any> { return this.call(["close_page"], { pageId }) }
  async disconnect(): Promise<void> { if (!this.connected) return; await this.client?.close(); this.connected = false; this.client = undefined; this.transport = undefined; this.tools.clear() }
}
