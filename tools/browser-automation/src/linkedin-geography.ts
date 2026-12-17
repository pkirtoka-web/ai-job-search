export type LinkedInLocation = { key: string; label: string; geoId?: string }

export const DEFAULT_LINKEDIN_LOCATIONS: readonly LinkedInLocation[] = [
  { key: "uae", label: "United Arab Emirates", geoId: "104305776" },
  { key: "worldwide", label: "Worldwide", geoId: "92000000" },
  { key: "serbia", label: "Serbia", geoId: "101855366" },
]

function normalize(value: string) {
  return value.normalize("NFKC").trim().toLowerCase().replace(/[\s.]+/g, " ")
}
const aliases = [
  ["uae", "u a e", "united arab emirates", "оаэ", "объединенные арабские эмираты", "объединённые арабские эмираты", "الإمارات العربية المتحدة"],
  ["worldwide", "global", "world", "весь мир", "по всему миру"],
  ["serbia", "srbija", "србија", "сербия"],
]
const knownLocation = (label: string) => DEFAULT_LINKEDIN_LOCATIONS[aliases.findIndex(group => group.includes(normalize(label)))]

export function resolveLinkedInLocations(value?: string | readonly string[]): LinkedInLocation[] {
  if (value === undefined) return [...DEFAULT_LINKEDIN_LOCATIONS]
  if (typeof value !== "string" && !Array.isArray(value)) throw new Error("LinkedIn locations must be a comma-separated list or an array")
  const entries = (typeof value === "string" ? value.split(",") : [...value]).map(v => v.trim()).filter(Boolean)
  if (!entries.length) throw new Error("At least one LinkedIn location is required")
  return [...new Map(entries.map(label => {
    const location = knownLocation(label) ?? { key: "custom:" + normalize(label), label }
    return [location.key, location]
  })).values()]
}

export function linkedInJobsUrl(query: string, scope: LinkedInLocation, pageIndex = 0) {
  const url = new URL("https://www.linkedin.com/jobs/search/")
  url.searchParams.set("keywords", query)
  url.searchParams.set("location", scope.label)
  if (scope.geoId) url.searchParams.set("geoId", scope.geoId)
  url.searchParams.set("f_TPR", "r1209600")
  if (pageIndex > 0) url.searchParams.set("start", String(pageIndex * 25))
  return url.toString()
}

export const LINKEDIN_LOCATION_EXPRESSION = `(() => {
  const inputs = [...document.querySelectorAll('input[aria-label*="location" i], input[aria-label*="местоположение" i], input[aria-label*="city, state" i], input[placeholder*="city, state" i], input[placeholder="Location" i], input[data-tracking-control-name*="location"]')];
  const value = inputs.find(input => input.getClientRects().length && input.value?.trim())?.value?.trim();
  if (value) return value;
  const aria = [...document.querySelectorAll('[aria-label^="Location "], [aria-label^="Местоположение "]')].find(node => node.getClientRects().length)?.getAttribute('aria-label');
  const label = aria?.replace(/^(?:Location|Местоположение)\\s*(?:[:–-]\\s*)?/i, '').trim();
  return label && !/^(?:filter|search field|search input|required|фильтр|поле поиска)$/i.test(label) ? label : null;
})()`

export function checkLinkedInLocation(scope: LinkedInLocation, observedUrl: unknown, observedLabel: unknown): "UI" | "URL" | null {
  let url: URL
  try { url = new URL(String(observedUrl)) } catch { return null }
  if (url.protocol !== "https:" || !/(^|\.)linkedin\.com$/i.test(url.hostname) || !/^\/jobs\/search(?:\/|$|-results(?:\/|$))/.test(url.pathname)) return null
  const matches = (value: string) => knownLocation(value)?.key === scope.key || normalize(value) === normalize(scope.label)
  const geoId = url.searchParams.get("geoId")
  const urlLabel = url.searchParams.get("location")
  const label = typeof observedLabel === "string" ? observedLabel.replace(/^(?:Location|Местоположение)\s+(?:[:–-]\s*)?/i, "").trim() : ""
  if (geoId && scope.geoId && geoId !== scope.geoId) return null
  if (urlLabel && !matches(urlLabel)) return null
  if (label) return matches(label) ? "UI" : null
  return (scope.geoId && geoId === scope.geoId) || (urlLabel && matches(urlLabel)) ? "URL" : null
}
