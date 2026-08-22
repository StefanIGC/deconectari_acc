import type { StoredIncident } from "./incident";
import { compactText, uniqueStrings } from "./text";

const STREET_ALIASES: Array<[RegExp, string]> = [
  [/\bA\.?\s+[ȘŞS]ciusev\b/gi, "Alexei Șciusev"],
  [/\b[ȘŞS]ciusev\b/gi, "Șciusev"],
  [/\bPu[șşs]kin\b/gi, "Alexandr Pușkin"],
  [/\bL\.?\s*Dumitriu\b/gi, "Liuba Dumitriu"],
  [/\bN\.?\s*Milescu\s+Sp[ăa]taru(?:l)?\b/gi, "Nicolae Milescu Spătaru"],
  [/\bG\.?\s*Alexandrescu\b/gi, "Grigore Alexandrescu"],
  [/\bL\.?\s*Damian\b/gi, "Liviu Damian"],
  [/\bC\.?\s*Negruzzi\b/gi, "Constantin Negruzzi"],
  [/\bFatarilor\b/gi, "Făterilor"],
  [/\bF[ăâ]tarilor\b/gi, "Făterilor"],
  [/\bFeroviarelor\b/gi, "Feroviarilor"],
  [/\bB\.?\s*Voievod\b/gi, "Bogdan-Voievod"],
  [/[ȘŞS]efan\s+cel\s+Mare\b/gi, "Ștefan cel Mare și Sfânt"],
  [/\bSt\.?\s*Cel\s+Mare\b/gi, "Ștefan cel Mare și Sfânt"],
  [/\bConstructorilo\b/gi, "Constructorilor"],
  [/\bStramosilo\b/gi, "Strămoșilor"],
  [/\bSfinta\s+Vineri\b/gi, "Sfânta Vineri"],
  [/\bPot[îâ]rnichii\b/gi, "Potârnichii"],
  [/\bSf[îâ]ntul\s+Nicolai\b/gi, "Sfântul Nicolae"],
  [/\bVlaicu\s+P[îâ]rcalab\b/gi, "Vlaicu Pârcălab"],
  [/\bMitr\.?\s+Gurie\s+Grosu\b/gi, "Mitropolit Gurie Grosu"],
  [/\bMitr\.?\s+B[ăa]nulescu[ -]+Bodoni\b/gi, "Mitropolit Gavriil Bănulescu-Bodoni"],
];

const LOCALITY_PREFIXES: Array<[RegExp, string]> = [
  [/^Bub(?:ueci)?(?:\/Sat)?\.?\s*/i, "Bubuieci"],
  [/^Col\.?\s*/i, "Colonița"],
  [/^Ghidighici\/Oras\s*/i, "Ghidighici"],
  [/^Ghid\.?\s*/i, "Ghidighici"],
  [/^Stauc\.?\s*/i, "Stăuceni"],
  [/^Hulb\.?\s*/i, "Hulboaca"],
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
  return value.trim().match(/^\d+(?:\/\d+)?(?:\s*(?:\/\s*)?[a-z])?/i)?.[0] ?? "";
}

export function isPlaceholderStreet(value: string): boolean {
  const street = canonicalStreet(value);
  return !street || /^(?:Strada\s+)?(?:F[ăa]r[ăa]\s+nume|F\s*\/\s*N)$/i.test(street);
}

export function hasRecognizableStreet(
  incident: Pick<StoredIncident, "address" | "street">,
): boolean {
  const value = compactText(`${incident.street} ${incident.address}`);
  if (!value || isPlaceholderStreet(incident.street || incident.address)) return false;
  return /(?:^|[\s,./])(?:str(?:ada|adela)?|bd|bulevardul|[șşs]os(?:eaua)?|st)(?:\.|\s)/i.test(value);
}

export type IncidentGeocodingParts = { street: string; house: string; city: string };

function streetWithPrefix(value: string): string {
  const street = compactText(value);
  if (!street) return "";
  return /^(?:str(?:ada)?\.?|bd\.?|bulevardul|șos\.?|şos\.?|șoseaua)\s*/i.test(street)
    ? canonicalStreet(street)
    : canonicalStreet(`Strada ${street}`);
}

export function incidentGeocodingParts(incident: StoredIncident): IncidentGeocodingParts {
  const locality = incident.sector.split("(")[0].replace(/\bpartial\s+or\.?$/i, "").trim();
  let city = !locality || /^(botanica|buiucani|centru|ciocana|r[îi]șcani|telecentru)$/i.test(locality)
    ? "Chișinău"
    : locality;
  let streetInput = compactText(incident.street || incident.affectedStreets[0] || incident.address);
  let house = canonicalHouse(incident.house);

  for (const [prefix, prefixLocality] of LOCALITY_PREFIXES) {
    if (!prefix.test(streetInput)) continue;
    streetInput = compactText(streetInput.replace(prefix, ""));
    city = prefixLocality;
    break;
  }

  if (!house) {
    const embeddedHouse = streetInput.match(/^(.+?\D)\s+(\d+(?:\/\d+)?(?:\s*(?:\/\s*)?[a-z])?)$/i);
    if (embeddedHouse && Number(embeddedHouse[2].match(/^\d+/)?.[0]) < 1_000) {
      streetInput = compactText(embeddedHouse[1]);
      house = canonicalHouse(embeddedHouse[2]);
    }
  }

  if (!streetInput && incident.house) {
    const embeddedAddress = compactText(incident.house).match(/^(.+?)\s+(\d+(?:\/\d+)?(?:\s?[a-z])?)$/i);
    if (embeddedAddress) {
      streetInput = embeddedAddress[1];
      house = canonicalHouse(embeddedAddress[2]);
    }
  }

  let street = streetWithPrefix(streetInput);
  if (city === "Hulboaca" && /^Strada Negruzzi$/i.test(street)) street = "Strada Constantin Negruzzi";
  if (city === "Tohatin" && /^Strada Sfânta Vineri$/i.test(street) && /^15\s*\/\s*9$/i.test(house)) city = "Cheltuitori";
  return { street, house, city };
}

export function intersectionStreets(incident: StoredIncident): [string, string] | null {
  if (!incident.house || canonicalHouse(incident.house)) return null;
  const first = canonicalStreet(incident.street);
  const second = canonicalStreet(`Strada ${incident.house}`);
  if (!/^Strada\s+/i.test(first) || !/^Strada\s+/i.test(second) || isPlaceholderStreet(first)) return null;
  return [first, second];
}

export function incidentGeocodingQueries(incident: StoredIncident): string[] {
  const { street, house, city } = incidentGeocodingParts(incident);
  const suffix = `${city}, Municipiul Chișinău, Moldova`;
  return uniqueStrings([
    [`${street}${house ? ` ${house}` : ""}`, suffix].filter(Boolean).join(", "),
    [canonicalStreet(incident.address), suffix].filter(Boolean).join(", "),
    [street, suffix].filter(Boolean).join(", "),
  ].filter((query) => query.length > suffix.length + 2));
}
