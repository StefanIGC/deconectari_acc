import type { StoredIncident } from "./incident";
import { compactText, uniqueStrings } from "./text";

const STREET_ALIASES: Array<[RegExp, string]> = [
  [/\bA\.?\s+[ȘŞS]ciusev\b/gi, "Alexei Șciusev"],
  [/\b[ȘŞS]ciusev\b/gi, "Șciusev"],
  [/\bPu[șşs]kin\b/gi, "Alexandr Pușkin"],
  [/\bPot[îâ]rnichii\b/gi, "Potârnichii"],
  [/\bSf[îâ]ntul\s+Nicolai\b/gi, "Sfântul Nicolae"],
  [/\bVlaicu\s+P[îâ]rcalab\b/gi, "Vlaicu Pârcălab"],
  [/\bMitr\.?\s+Gurie\s+Grosu\b/gi, "Mitropolit Gurie Grosu"],
];

export function canonicalStreet(value: string): string {
  let street = compactText(value)
    .replaceAll("Ş", "Ș")
    .replaceAll("ş", "ș")
    .replaceAll("Ţ", "Ț")
    .replaceAll("ţ", "ț")
    .replace(/^str(?:ada)?\.?\s*/i, "Strada ")
    .replace(/^bd\.?\s*/i, "Bulevardul ")
    .replace(/^șos\.?\s*/i, "Șoseaua ");
  for (const [pattern, replacement] of STREET_ALIASES) street = street.replace(pattern, replacement);
  return compactText(street);
}

export function canonicalHouse(value: string): string {
  return value.trim().match(/^\d+(?:\/\d+)?(?:\s?[a-z])?/i)?.[0] ?? "";
}

export function intersectionStreets(incident: StoredIncident): [string, string] | null {
  if (!incident.house || canonicalHouse(incident.house)) return null;
  const first = canonicalStreet(incident.street);
  const second = canonicalStreet(`Strada ${incident.house}`);
  if (!first || !second || !/^Strada\s+/i.test(second)) return null;
  return [first, second];
}

export function incidentGeocodingQueries(incident: StoredIncident): string[] {
  const locality = incident.sector.split("(")[0].replace(/\bpartial\s+or\.?$/i, "").trim();
  const city = !locality || /^(botanica|buiucani|centru|ciocana|r[îi]șcani|telecentru)$/i.test(locality)
    ? "Chișinău"
    : locality;
  const street = canonicalStreet(incident.street || incident.affectedStreets[0] || incident.address);
  const house = canonicalHouse(incident.house);
  const suffix = `${city}, Municipiul Chișinău, Moldova`;
  return uniqueStrings([
    [`${street}${house ? ` ${house}` : ""}`, suffix].filter(Boolean).join(", "),
    [canonicalStreet(incident.address), suffix].filter(Boolean).join(", "),
    [street, suffix].filter(Boolean).join(", "),
  ].filter((query) => query.length > suffix.length + 2));
}
