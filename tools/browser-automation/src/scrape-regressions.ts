import { classifyAvailability } from "./availability.ts"
import { routeScrapeArgs } from "./command-router.ts"

const cases = [
  ["scrape", ["HH", "LINKEDIN_JOBS", "LINKEDIN_POSTS", "LINKEDIN_FEED"]],
  ["scrape hh.ru", ["HH"]],
  ["scrape linkedin", ["LINKEDIN_JOBS", "LINKEDIN_POSTS", "LINKEDIN_FEED"]],
] as const
for (const [command, expected] of cases) {
  const actual = routeScrapeArgs(command.split(" ")).channels
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${command}: ${JSON.stringify(actual)}`)
}
const archived = classifyAvailability("Директор по информационным технологиям (CIO). В архиве с 10 сентября 2026 года. Работодатель больше не принимает отклики.", "hh")
if (archived.status !== "ARCHIVED" || archived.archivedAt !== "10 сентября 2026 года") throw new Error("HH archive fixture failed")
if (classifyAvailability("No longer accepting applications", "linkedin").status !== "CLOSED") throw new Error("LinkedIn closed fixture failed")
if (classifyAvailability("Job card without detail", "linkedin").status !== "UNKNOWN") throw new Error("Unknown availability fixture failed")
console.log("SCR-001..SCR-004 regression fixtures PASS")
