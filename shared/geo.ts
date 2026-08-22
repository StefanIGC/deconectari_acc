import type { StoredIncident } from "./incident";
import { incidentGeocodingParts } from "./addressNormalization";
import { normalizeText } from "./text";

export type GeoPoint = {
  latitude: number;
  longitude: number;
  displayName: string;
  quality: "exact" | "approximate";
};

export type NearbyIncident = StoredIncident & {
  distanceMeters: number;
};

export function incidentLocationKey(incident: Pick<StoredIncident, "address" | "sector">): string | null {
  const address = normalizeText(incident.address);
  if (!address || address.includes("fara nume") || /(?:^|\s)f\s*(?:\/|\s)\s*n(?:\s|$)/.test(address)) return null;
  return `${address}|${normalizeText(incident.sector)}`;
}

const EARTH_RADIUS_METERS = 6_371_000;
const LOCATION_CENTROIDS: Array<[string, number, number]> = [
  ["vadul lui voda", 47.0915, 29.0755],
  ["ghidighici", 47.0932, 28.7672],
  ["gratiesti", 47.1002, 28.8172],
  ["stauceni", 47.0874, 28.8704],
  ["cheltuitori", 47.0621, 28.9322],
  ["bubuieci", 46.9939, 28.9512],
  ["budesti", 47.0632, 29.1082],
  ["colonita", 47.0348, 28.9584],
  ["durlesti", 47.0172, 28.7522],
  ["ialoveni", 46.9431, 28.7778],
  ["singera", 46.9154, 28.9658],
  ["tohatin", 47.0452, 28.9701],
  ["vatra", 47.0741, 28.7355],
  ["telecentru", 46.9958, 28.8168],
  ["botanica", 46.9876, 28.8652],
  ["buiucani", 47.0372, 28.8046],
  ["centru", 47.0138, 28.8367],
  ["ciocana", 47.0357, 28.8848],
  ["riscani", 47.045, 28.8613],
  ["codru", 46.9758, 28.8197],
];

function deterministicJitter(seed: string): [number, number] {
  let hash = 2166136261;
  for (const character of seed) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  const latitude = (((hash >>> 8) % 2_001) - 1_000) / 140_000;
  const longitude = (((hash >>> 19) % 2_001) - 1_000) / 105_000;
  return [latitude, longitude];
}

export function approximateLocation(sector: string, seed: string): GeoPoint {
  const [centroidLatitude, centroidLongitude] = locationCentroid(sector);
  const [latitudeJitter, longitudeJitter] = deterministicJitter(seed);
  return {
    latitude: centroidLatitude + latitudeJitter,
    longitude: centroidLongitude + longitudeJitter,
    displayName: sector ? `Poziție aproximativă — ${sector}` : "Poziție aproximativă — Chișinău",
    quality: "approximate",
  };
}

export function approximateIncidentLocation(incident: StoredIncident): GeoPoint {
  const { city } = incidentGeocodingParts(incident);
  const locality = city && normalizeText(city) !== "chisinau" ? city : incident.sector;
  return approximateLocation(locality, incident.sourceId);
}

export function locationCentroid(sector: string): [number, number] {
  const normalized = normalizeText(sector);
  const centroid = LOCATION_CENTROIDS.find(([name]) => normalized.includes(name));
  return centroid ? [centroid[1], centroid[2]] : [47.0105, 28.8638];
}

function radians(value: number): number {
  return (value * Math.PI) / 180;
}

export function distanceMeters(a: Pick<GeoPoint, "latitude" | "longitude">, b: Pick<GeoPoint, "latitude" | "longitude">): number {
  const latitudeDelta = radians(b.latitude - a.latitude);
  const longitudeDelta = radians(b.longitude - a.longitude);
  const startLatitude = radians(a.latitude);
  const endLatitude = radians(b.latitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(startLatitude) * Math.cos(endLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(haversine));
}

export function incidentsWithinRadius(
  incidents: StoredIncident[],
  point: Pick<GeoPoint, "latitude" | "longitude">,
  radiusMeters: number,
): NearbyIncident[] {
  return incidents
    .filter(
      (incident) =>
        incident.latitude !== undefined &&
        incident.longitude !== undefined &&
        incident.geocodeQuality !== "approximate",
    )
    .map((incident) => ({
      ...incident,
      distanceMeters: distanceMeters(point, {
        latitude: incident.latitude!,
        longitude: incident.longitude!,
      }),
    }))
    .filter((incident) => incident.distanceMeters <= radiusMeters)
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
}

export function nearbyAddressSuggestions(incidents: NearbyIncident[], limit = 8): NearbyIncident[] {
  const unique = new Map<string, NearbyIncident>();
  for (const incident of incidents) {
    if (!incident.address) continue;
    const key = normalizeText(incident.address);
    const existing = unique.get(key);
    if (!existing || incident.distanceMeters < existing.distanceMeters) unique.set(key, incident);
  }
  return [...unique.values()].sort((a, b) => a.distanceMeters - b.distanceMeters).slice(0, limit);
}

export function formatDistance(distance: number): string {
  if (distance < 1_000) return `${Math.round(distance / 10) * 10} m`;
  return `${(distance / 1_000).toFixed(distance < 10_000 ? 1 : 0)} km`;
}
