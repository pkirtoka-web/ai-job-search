import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { readFile, mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { resolve } from "node:path"
import { replayFile } from "../src/replay.ts"

const input = resolve(import.meta.dir,"../test-artifacts/hh-live-final-recovered.json")
const output = resolve(await mkdtemp(resolve(tmpdir(),"hh-replay-")),"normalized.json")

describe.skipIf(!existsSync(input))("recovered HH replay contract", () => {
  test("normalizes all five records without network", async () => {
    const data: any = await replayFile(input, output)
    expect(data.results).toHaveLength(5)
    const byCompany = (name: string) => data.results.find((item: any) => item.company.name === name)
    expect(byCompany("Synergy of Lake Technology")).toMatchObject({ industry: "Fintech", jobFunction: "Technology / Financial Technology", remotePolicy: "remote" })
    expect(byCompany("NAUKA").technicalSkills).toEqual(expect.arrayContaining(["Java", "RAG", "CI/CD"]))
    expect(byCompany("Автошкола За рулём").functionalRelevance).toBe("REJECTED")
    expect(byCompany("Плати по всему миру").industry).toBe("Fintech")
    expect(byCompany("Satory Company LTD").languages).toEqual(expect.arrayContaining(["русский", "казахский"]))
  })
  test("round-trips UTF-8 directly through Node fs", async () => {
    const text = await readFile(output, "utf8")
    expect(text).toContain("Плати по всему миру")
    expect(text).toContain("казахский")
    expect(JSON.parse(text).results[0].descriptionText).toContain("финтех")
  })
})
