import { describe, expect, it } from "vitest";
import type { StoredIncident } from "../shared/incident";
import {
  canonicalStreet,
  canonicalHouse,
  hasRecognizableStreet,
  incidentGeocodingParts,
  incidentGeocodingQueries,
  intersectionStreets,
  isPlaceholderStreet,
} from "../shared/addressNormalization";

const incident = (street: string, house = "", sector = "Centru"): StoredIncident => ({
  sourceId: "test",
  category: "sewer_incident",
  ticketNumber: "1",
  sector,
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
  it("recognizes real street labels but rejects placeholder and locality-only values", () => {
    expect(hasRecognizableStreet({ street: "str. Sfinta Vineri", address: "str. Sfinta Vineri 15/9" })).toBe(true);
    expect(hasRecognizableStreet({ street: "Ghid.St.Cel Mare", address: "Ghid.St.Cel Mare F/N" })).toBe(true);
    expect(hasRecognizableStreet({ street: "str. Fara nume", address: "str. Fara nume" })).toBe(false);
    expect(hasRecognizableStreet({ street: "or. Stauceni", address: "or. Stauceni, sat. Goianul Nou" })).toBe(false);
  });

  it("expands common ACC abbreviations and legacy spellings", () => {
    expect(canonicalStreet("str. Sfîntul Nicolai")).toBe("Strada Sfântul Nicolae");
    expect(canonicalStreet("str. Vlaicu Pîrcalab")).toBe("Strada Vlaicu Pârcălab");
    expect(canonicalStreet("str. Mitr. Gurie Grosu")).toBe("Strada Mitropolit Gurie Grosu");
    expect(canonicalStreet("str. Mitr. Bănulescu Bodoni")).toBe("Strada Mitropolit Gavriil Bănulescu-Bodoni");
    expect(canonicalStreet("str. Potîrnichii")).toBe("Strada Potârnichii");
    expect(canonicalStreet("str. L.Dumitriu")).toBe("Strada Liuba Dumitriu");
    expect(canonicalStreet("str. Fatarilor")).toBe("Strada Făterilor");
    expect(canonicalStreet("str.B. Voievod")).toBe("Strada Bogdan-Voievod");
    expect(canonicalStreet("str. Șefan cel Mare")).toBe("Strada Ștefan cel Mare și Sfânt");
  });

  it("builds precise house-first queries", () => {
    expect(incidentGeocodingQueries(incident("str. Sfîntul Nicolai", "56/1"))[0]).toContain("Strada Sfântul Nicolae 56/1");
    expect(canonicalHouse("27/A")).toBe("27/A");
  });

  it("recognizes a second street stored by ACC in the house column", () => {
    expect(intersectionStreets(incident("str. A. Şciusev", "Puskin"))).toEqual([
      "Strada Alexei Șciusev",
      "Strada Alexandr Pușkin",
    ]);
  });

  it("does not treat a locality or an unnamed street as an intersection", () => {
    expect(intersectionStreets(incident("Bubueci/Sat", "F/N", "Botanica"))).toBeNull();
    expect(intersectionStreets(incident("str. Fara nume", "Crasescu 1", "Vatra (Buiucani)"))).toBeNull();
    expect(isPlaceholderStreet("str. Fara nume")).toBe(true);
    expect(isPlaceholderStreet("str. Fără nume")).toBe(true);
    expect(isPlaceholderStreet("str. Petricani")).toBe(false);
  });

  it("extracts suburb prefixes from compact ACC addresses", () => {
    expect(incidentGeocodingParts(incident("Bub.Livezilor", "27 A", "Botanica"))).toEqual({
      street: "Strada Livezilor",
      house: "27 A",
      city: "Bubuieci",
    });
    expect(incidentGeocodingParts(incident("Hulb.Negruzzi", "17", "Rîşcani"))).toEqual({
      street: "Strada Constantin Negruzzi",
      house: "17",
      city: "Hulboaca",
    });
    expect(incidentGeocodingParts(incident("Ghid.St.Cel Mare", "F/N", "Rîşcani"))).toEqual({
      street: "Strada Ștefan cel Mare și Sfânt",
      house: "",
      city: "Ghidighici",
    });
  });

  it("recovers a street and house shifted into the ACC house column", () => {
    expect(incidentGeocodingParts(incident("Ghidighici/Oras", "Feroviarelor 1/5", "Rîşcani"))).toEqual({
      street: "Strada Feroviarilor",
      house: "1/5",
      city: "Ghidighici",
    });
  });

  it("recognizes the mapped village for the Sfânta Vineri address", () => {
    expect(incidentGeocodingParts(incident("str. Sfinta Vineri", "15/9", "Tohatin (Ciocana)"))).toEqual({
      street: "Strada Sfânta Vineri",
      house: "15/9",
      city: "Cheltuitori",
    });
  });

  it("extracts a house number embedded in a planned-notice street", () => {
    expect(incidentGeocodingParts(incident("str.B. Voievod 10", "", ""))).toEqual({
      street: "Strada Bogdan-Voievod",
      house: "10",
      city: "Chișinău",
    });
    expect(incidentGeocodingParts(incident("str. 31 August 1989", "", "Centru")).house).toBe("");
  });
});
