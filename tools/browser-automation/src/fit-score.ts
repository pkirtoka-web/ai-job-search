import { access } from "node:fs/promises"
import { resolve } from "node:path"

export type FitAssessment = { status: "SCORED" | "NOT_SCORABLE"; fitScore: number | null; method: string; limitation?: string }

export async function assessFitScore(input: { title: string; description: string }): Promise<FitAssessment> {
  const method = resolve(process.cwd(), ".claude", "skills", "job-application-assistant", "04-job-evaluation.md")
  try { await access(method) } catch { return { status: "NOT_SCORABLE", fitScore: null, method, limitation: "Fit Score instructions are unavailable" } }
  if (!input.description.trim()) return { status: "NOT_SCORABLE", fitScore: null, method, limitation: "Description is empty" }
  return { status: "NOT_SCORABLE", fitScore: null, method, limitation: "Interactive assessment requires the existing evaluation stage; no score was invented" }
}
