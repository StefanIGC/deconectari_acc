import { describe, expect, it } from "vitest";
import { distanceMeters, incidentsWithinRadius } from "../shared/geo";
import type { StoredIncident } from "../shared/incident";

const baseIncident: StoredIncident = {
  sourceId: "geo-1",
  category: "aqueduct_incident",
  ticketNumber: "1",
  sector: "Centru",
  street: "str. Test",
  house: "1",
  address: "str. Test 1",
  reason: "test",
  status: "",
  detectedAt: "",
  disconnectedAt: "",
  reconnectAt: "",
  publishedAt: "",
  affectedStreets: [],
  tankerLocation: "",
  drainLocation: "",
  rawText: "",
  rawCells: [],
  sourceUrl: "https://acc.md/disconnections",
  active: true,
  firstSeenAt: 1,
  lastSeenAt: 1,
  latitude: 47.0245,
  longitude: 28.8323,
};

describe("geographic matching", () => {
  it("calculates plausible distances inside Chisinau", () => {
    const distance = distanceMeters(
      { latitude: 47.0245, longitude: 28.8323 },
      { latitude: 47.0302, longitude: 28.8411 },
    );
    expect(distance).toBeGreaterThan(800);
    expect(distance).toBeLessThan(1_100);
  });

  it("keeps only incidents inside the selected radius", () => {
    const matches = incidentsWithinRadius(
      [baseIncident, { ...baseIncident, sourceId: "geo-2", latitude: 47.08, longitude: 28.9 }],
      { latitude: 47.0246, longitude: 28.8324 },
      1_000,
    );
    expect(matches.map((incident) => incident.sourceId)).toEqual(["geo-1"]);
  });

  it("never treats approximate sector coordinates as a nearby address", () => {
    const matches = incidentsWithinRadius(
      [{ ...baseIncident, geocodeQuality: "approximate" }],
      { latitude: 47.0245, longitude: 28.8323 },
      1_000,
    );
    expect(matches).toEqual([]);
  });
});
