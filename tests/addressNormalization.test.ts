import { describe, expect, it } from "vitest";
import type { StoredIncident } from "../shared/incident";
import { canonicalStreet, incidentGeocodingQueries, intersectionStreets } from "../shared/addressNormalization";

const incident = (street: string, house = ""): StoredIncident => ({
  sourceId: "test",
  category: "sewer_incident",
  ticketNumber: "1",
  sector: "Centru",
  street,
  house,
  address: `${street} ${house}`.trim(),
  reason: "Test",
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
  sourceUrl: "",
  active: true,
  firstSeenAt: 0,
  lastSeenAt: 0,
});

describe("ACC address normalization", () => {
  it("expands common ACC abbreviations and legacy spellings", () => {
    expect(canonicalStreet("str. Sfîntul Nicolai")).toBe("Strada Sfântul Nicolae");
    expect(canonicalStreet("str. Vlaicu Pîrcalab")).toBe("Strada Vlaicu Pârcălab");
    expect(canonicalStreet("str. Mitr. Gurie Grosu")).toBe("Strada Mitropolit Gurie Grosu");
    expect(canonicalStreet("str. Potîrnichii")).toBe("Strada Potârnichii");
  });

  it("builds precise house-first queries", () => {
    expect(incidentGeocodingQueries(incident("str. Sfîntul Nicolai", "56/1"))[0]).toContain("Strada Sfântul Nicolae 56/1");
  });

  it("recognizes a second street stored by ACC in the house column", () => {
    expect(intersectionStreets(incident("str. A. Şciusev", "Puskin"))).toEqual([
      "Strada Alexei Șciusev",
      "Strada Alexandr Pușkin",
    ]);
  });
});
