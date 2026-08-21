import type { StoredIncident } from "./incident";
import { normalizeText, uniqueStrings } from "./text";

export type IncidentMatch = StoredIncident & {
  matchScore: number;
  matchLevel: "exact" | "street" | "sector" | "related";
};

function meaningfulTokens(value: string): string[] {
  return normalizeText(value)
    .split(" ")
    .filter((token) => token.length >= 3 && !/^\d+$/.test(token));
}

function levenshteinDistance(left: string, right: string): number {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      current[rightIndex] = Math.min(
        current[rightIndex - 1] + 1,
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1),
      );
    }
    previous.splice(0, previous.length, ...current);
  }
  return previous[right.length];
}

function approximatelyContains(candidate: string, token: string): boolean {
  if (candidate.includes(token)) return true;
  const tolerance = token.length >= 8 ? 2 : 1;
  return meaningfulTokens(candidate).some(
    (candidateToken) =>
      Math.abs(candidateToken.length - token.length) <= tolerance &&
      levenshteinDistance(candidateToken, token) <= tolerance,
  );
}

export function scoreIncidentForAddress(
  incident: Pick<StoredIncident, "address" | "street" | "house" | "sector" | "affectedStreets" | "rawText">,
  address: string,
): { score: number; level: IncidentMatch["matchLevel"] } {
  const needle = normalizeText(address);
  if (!needle) return { score: 0, level: "related" };

  const directAddress = normalizeText(incident.address);
  const street = normalizeText(incident.street);
  const sector = normalizeText(incident.sector);
  const affected = incident.affectedStreets.map(normalizeText);
  const haystack = normalizeText(
    [incident.address, incident.street, incident.house, incident.sector, ...incident.affectedStreets, incident.rawText].join(" "),
  );

  if (directAddress && (directAddress.includes(needle) || needle.includes(directAddress))) {
    return { score: 120, level: "exact" };
  }

  const addressTokens = meaningfulTokens(needle);
  const approximateStreetMatch = meaningfulTokens(street || directAddress).some((streetToken) =>
    addressTokens.some((addressToken) => approximatelyContains(streetToken, addressToken)),
  );
  const normalizedHouse = normalizeText(incident.house);
  if (approximateStreetMatch && normalizedHouse && needle.includes(normalizedHouse)) {
    return { score: 110, level: "exact" };
  }
  if (approximateStreetMatch) {
    return { score: 88, level: "street" };
  }

  const streetCandidate = [street, ...affected].find(
    (candidate) => candidate && (candidate.includes(needle) || needle.includes(candidate)),
  );
  if (streetCandidate) return { score: 95, level: "street" };

  const matchingTokens = addressTokens.filter((token) => approximatelyContains(haystack, token));
  const sectorMatch = sector && (needle.includes(sector) || sector.includes(needle));

  if (sectorMatch) {
    return { score: 50 + matchingTokens.length * 5, level: "sector" };
  }

  const score = matchingTokens.length * 12;
  return { score, level: score >= 24 ? "related" : "related" };
}

export function matchIncidents(incidents: StoredIncident[], address: string): IncidentMatch[] {
  return incidents
    .map((incident) => {
      const match = scoreIncidentForAddress(incident, address);
      return { ...incident, matchScore: match.score, matchLevel: match.level };
    })
    .filter((incident) => incident.matchScore >= 20)
    .sort((a, b) => b.matchScore - a.matchScore || b.lastSeenAt - a.lastSeenAt);
}

export function buildAddressSuggestions(incidents: StoredIncident[], query: string, limit = 8): string[] {
  const needle = normalizeText(query);
  const candidates = uniqueStrings(
    incidents.flatMap((incident) => [incident.address, incident.street, ...incident.affectedStreets, incident.sector]),
  );

  if (!needle) return candidates.slice(0, limit);

  return candidates
    .map((candidate) => {
      const normalized = normalizeText(candidate);
      const starts = normalized.startsWith(needle) ? 0 : 1;
      const contains = normalized.includes(needle) ? 0 : 1;
      const tokenHits = meaningfulTokens(needle).filter((token) => approximatelyContains(normalized, token)).length;
      return { candidate, starts, contains, tokenHits };
    })
    .filter(({ contains, tokenHits }) => contains === 0 || tokenHits > 0)
    .sort((a, b) => a.starts - b.starts || a.contains - b.contains || b.tokenHits - a.tokenHits)
    .slice(0, limit)
    .map(({ candidate }) => candidate);
}
