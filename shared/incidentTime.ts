import type { StoredIncident } from "./incident";
import { normalizeText } from "./text";

export type IncidentPeriod = "current" | "upcoming" | "past";

const MONTHS: Record<string, number> = {
  ianuarie: 1,
  februarie: 2,
  martie: 3,
  aprilie: 4,
  mai: 5,
  iunie: 6,
  iulie: 7,
  august: 8,
  septembrie: 9,
  octombrie: 10,
  noiembrie: 11,
  decembrie: 12,
};

function dateKey(year: number, month: number, day: number): string | null {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const candidate = new Date(Date.UTC(year, month - 1, day));
  if (candidate.getUTCFullYear() !== year || candidate.getUTCMonth() !== month - 1 || candidate.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function localDateKey(value = Date.now()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Chisinau",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function extractDateKeys(value: string): string[] {
  const dates = new Set<string>();
  for (const match of value.matchAll(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\b/g)) {
    const shortYear = Number(match[3]);
    const key = dateKey(shortYear < 100 ? 2000 + shortYear : shortYear, Number(match[2]), Number(match[1]));
    if (key) dates.add(key);
  }

  const normalized = normalizeText(value);
  for (const match of normalized.matchAll(/\b(\d{1,2})\s+(ianuarie|februarie|martie|aprilie|mai|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie)\s+(\d{4})\b/g)) {
    const key = dateKey(Number(match[3]), MONTHS[match[2]], Number(match[1]));
    if (key) dates.add(key);
  }
  return [...dates].sort();
}

export function incidentServiceDate(incident: StoredIncident): string | null {
  if (incident.category === "planned_notice") {
    const planned = extractDateKeys([incident.rawText, incident.disconnectedAt, incident.reconnectAt, incident.detectedAt].join(" "));
    if (planned.length > 0) return planned.at(-1)!;
    return extractDateKeys(incident.publishedAt).at(-1) ?? null;
  }

  const operational = extractDateKeys([
    incident.detectedAt,
    incident.disconnectedAt,
    incident.reconnectAt,
    incident.rawText,
    incident.publishedAt,
  ].join(" "));
  return operational.at(-1) ?? null;
}

export function incidentPeriod(incident: StoredIncident, today = localDateKey()): IncidentPeriod {
  const serviceDate = incidentServiceDate(incident);
  if (!serviceDate) return incident.active ? "current" : "past";
  if (serviceDate < today) return "past";
  if (serviceDate > today && incident.category === "planned_notice") return "upcoming";
  return "current";
}

export function shouldBeCurrent(incident: StoredIncident, today = localDateKey()): boolean {
  const period = incidentPeriod(incident, today);
  return period === "current" || period === "upcoming";
}

export function incidentWasVisibleOnDate(incident: StoredIncident, selectedDate: string): boolean {
  const serviceDate = incidentServiceDate(incident);
  if (incident.category === "planned_notice" && serviceDate) return serviceDate === selectedDate;

  const firstSeenDate = localDateKey(incident.firstSeenAt);
  const lastSeenDate = localDateKey(incident.lastSeenAt);
  if (firstSeenDate <= selectedDate && selectedDate <= lastSeenDate) return true;
  return serviceDate === selectedDate;
}

export function incidentBelongsToDate(incident: StoredIncident, selectedDate: string): boolean {
  return incidentWasVisibleOnDate(incident, selectedDate);
}

export function mergeIncidentTimelines(incidents: StoredIncident[]): StoredIncident[] {
  const groups = new Map<string, { selected: StoredIncident; firstSeenAt: number; lastSeenAt: number }>();
  for (const incident of incidents) {
    const logicalKey = [
      incident.category,
      normalizeText(incident.ticketNumber),
      normalizeText(incident.address),
      incidentServiceDate(incident) ?? "fara-data",
    ].join("|");
    const group = groups.get(logicalKey);
    if (!group) {
      groups.set(logicalKey, { selected: incident, firstSeenAt: incident.firstSeenAt, lastSeenAt: incident.lastSeenAt });
      continue;
    }
    group.firstSeenAt = Math.min(group.firstSeenAt, incident.firstSeenAt);
    group.lastSeenAt = Math.max(group.lastSeenAt, incident.lastSeenAt);
    if (
      (incident.active && !group.selected.active) ||
      (incident.active === group.selected.active && incident.lastSeenAt > group.selected.lastSeenAt)
    ) group.selected = incident;
  }
  return [...groups.values()].map((group) => ({
    ...group.selected,
    firstSeenAt: group.firstSeenAt,
    lastSeenAt: group.lastSeenAt,
  }));
}

export function formatServiceDate(incident: StoredIncident): string {
  const key = incidentServiceDate(incident);
  if (!key) return incident.reconnectAt || incident.disconnectedAt || incident.detectedAt || incident.publishedAt || "Ora nu este indicată";
  const [year, month, day] = key.split("-").map(Number);
  const date = new Intl.DateTimeFormat("ro-MD", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(
    Date.UTC(year, month - 1, day),
  );
  const time = incident.reconnectAt || incident.disconnectedAt;
  return time && extractDateKeys(time).length === 0 ? `${date} · ${time}` : date;
}
