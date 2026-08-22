import { describe, expect, it } from "vitest";
import { approximateIncidentLocation, approximateLocation, distanceMeters, incidentLocationKey, incidentsWithinRadius, nearbyAddressSuggestions } from "../shared/geo";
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
  it("builds a stable location key while rejecting unnamed addresses", () => {
    expect(incidentLocationKey(baseIncident)).toBe("test 1|centru");
    expect(incidentLocationKey({ address: "str. Fără nume", sector: "Budeşti" })).toBeNull();
    expect(incidentLocationKey({ address: "Vadul lui Vodă F/N", sector: "Vadul lui Vodă" })).toBeNull();
  });

  it("places an unresolved incident near its declared locality", () => {
    const point = approximateLocation("Budeşti (Ciocana)", "incident-1");
    expect(point.quality).toBe("approximate");
    expect(point.displayName).toContain("Budeşti");
    expect(point.latitude).toBeGreaterThan(47.04);
    expect(point.longitude).toBeGreaterThan(29.08);
  });

  it("prefers a locality parsed from the compact ACC address over a broad sector", () => {
    const point = approximateIncidentLocation({
      ...baseIncident,
      sourceId: "bubuieci-fallback",
      sector: "Botanica",
      street: "Bubueci/Sat",
      house: "F/N",
      address: "Bubueci/Sat F/N",
    });
    expect(point.displayName).toContain("Bubuieci");
    expect(point.longitude).toBeGreaterThan(28.93);
  });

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

  it("suggests only unique addresses already found in the geographic radius", () => {
    const suggestions = nearbyAddressSuggestions([
      { ...baseIncident, sourceId: "farther", distanceMeters: 800 },
      { ...baseIncident, sourceId: "closer", address: "STR TEST 1", distanceMeters: 120 },
      { ...baseIncident, sourceId: "second", address: "str. Test 2", distanceMeters: 350 },
    ]);

    expect(suggestions.map((incident) => incident.sourceId)).toEqual(["closer", "second"]);
  });
});
