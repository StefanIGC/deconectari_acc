import type { StoredIncident } from "./incident";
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

const EARTH_RADIUS_METERS = 6_371_000;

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
