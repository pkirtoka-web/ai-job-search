import { describe, expect, test } from "bun:test"
import { ChromeDevToolsMcpClient } from "../tools/browser-automation/src/mcp-client.ts"
import { CareerPortalExecutor } from "../tools/browser-automation/src/career-portal-executor.ts"

function mockTransport() {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = []
  return { calls, listTools: async () => ({ tools: [{ name: "new_page" }, { name: "take_snapshot" }, { name: "evaluate_script" }, { name: "close_page" }] }), callTool: async (name: string, args: Record<string, unknown>) => { calls.push({ name, args }); if (name === "list_pages") return []; if (name === "new_page") return { pageId: 10 }; if (name === "take_snapshot") return { content: [{ type: "text", text: 'uid=1_1 textbox "Профессия или направление"' }] }; if (name === "evaluate_script") return { content: [{ type: "text", text: '```json\n[{"title":"Директор по разработке","url":"https://example.test/vacancy/12345","raw":"Директор по разработке"}]\n```' }] }; return {} } }
}

describe("programmatic Chrome MCP pipeline", () => {
  test("discovers tool schemas and invokes tools", async () => {
    const transport = mockTransport(); const client = new ChromeDevToolsMcpClient({ transport }); await client.connect(); expect((await client.listTools()).map(x => x.name)).toContain("evaluate_script"); await client.newPage("https://example.test"); expect(transport.calls[0].name).toBe("new_page")
  })
  test("persists raw cards before detail processing", async () => {
    const transport = mockTransport(); const client = new ChromeDevToolsMcpClient({ transport }); const saved: any[] = []; const executor = new CareerPortalExecutor(client, async cards => saved.push(...cards)); const result = await executor.execute({ sourceId: "test", portalId: "portal-test", companyName: "Test", url: "https://example.test", searchInput: "Профессия или направление", cardSelector: "a" }, "run-test", ["директор"], 0); expect(result.rawCards).toHaveLength(1); expect(saved[0].rawCardId).toBe("run-test:test:директор:0"); expect(result.status).toBe("SEARCHED_WITH_RESULTS")
  })
})
