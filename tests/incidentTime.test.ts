import { describe, expect, it } from "vitest";
import type { StoredIncident } from "../shared/incident";
import { extractDateKeys, formatServiceDate, incidentBelongsToDate, incidentPeriod, incidentWasVisibleOnDate, mergeIncidentTimelines } from "../shared/incidentTime";

const base: StoredIncident = {
  sourceId: "test",
  category: "aqueduct_incident",
  ticketNumber: "1",
  sector: "Centru",
  street: "str. Test",
  house: "1",
  address: "str. Test 1",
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
};

describe("incident time classification", () => {
  it("recognizes numeric and Romanian calendar dates", () => {
    expect(extractDateKeys("22.08.2026 și 26 august 2026")).toEqual(["2026-08-22", "2026-08-26"]);
  });

  it("archives operational incidents whose latest relevant date is in the past", () => {
    expect(incidentPeriod({ ...base, detectedAt: "21.08.2026" }, "2026-08-22")).toBe("past");
    expect(incidentPeriod({ ...base, detectedAt: "21.08.2026", reconnectAt: "22.08.2026 14:00" }, "2026-08-22")).toBe("current");
  });

  it("keeps future planned notices in the current view", () => {
    const planned = { ...base, category: "planned_notice" as const, rawText: "Miercuri, 26 august 2026", disconnectedAt: "09:00 – 17:00" };
    expect(incidentPeriod(planned, "2026-08-22")).toBe("upcoming");
    expect(formatServiceDate(planned)).toContain("26 aug.");
  });

  it("keeps undated active source rows current and archives inactive ones", () => {
    expect(incidentPeriod(base, "2026-08-22")).toBe("current");
    expect(incidentPeriod({ ...base, active: false }, "2026-08-22")).toBe("past");
  });

  it("reconstructs the map for a previous observation date", () => {
    const observed = {
      ...base,
      firstSeenAt: Date.UTC(2026, 7, 20, 12),
      lastSeenAt: Date.UTC(2026, 7, 21, 12),
    };
    expect(incidentWasVisibleOnDate(observed, "2026-08-20")).toBe(true);
    expect(incidentWasVisibleOnDate(observed, "2026-08-21")).toBe(true);
    expect(incidentWasVisibleOnDate(observed, "2026-08-22")).toBe(false);
  });

  it("places dated planned work only on its service day", () => {
    const planned = {
      ...base,
      category: "planned_notice" as const,
      rawText: "Lucrări planificate pe 26 august 2026",
      firstSeenAt: Date.UTC(2026, 7, 21, 12),
      lastSeenAt: Date.UTC(2026, 7, 25, 12),
    };
    expect(incidentWasVisibleOnDate(planned, "2026-08-21")).toBe(false);
    expect(incidentWasVisibleOnDate(planned, "2026-08-26")).toBe(true);
  });

  it("selects only records belonging to the requested deletion day", () => {
    const today = "2026-08-23";
    const operational = {
      ...base,
      detectedAt: "22.08.2026",
      firstSeenAt: Date.UTC(2026, 7, 22, 12),
      lastSeenAt: Date.UTC(2026, 7, 23, 12),
    };
    const futurePlanned = {
      ...base,
      category: "planned_notice" as const,
      rawText: "Lucrări planificate pe 26 august 2026",
    };

    expect(incidentBelongsToDate(operational, today)).toBe(true);
    expect(incidentBelongsToDate(futurePlanned, today)).toBe(false);
  });

  it("keeps the full observation window when ACC changes a source id", () => {
    const earlier = {
      ...base,
      sourceId: "old-source",
      active: false,
      firstSeenAt: Date.UTC(2026, 7, 21, 12),
      lastSeenAt: Date.UTC(2026, 7, 21, 16),
    };
    const current = {
      ...base,
      sourceId: "new-source",
      firstSeenAt: Date.UTC(2026, 7, 22, 8),
      lastSeenAt: Date.UTC(2026, 7, 22, 12),
    };
    const [merged] = mergeIncidentTimelines([earlier, current]);
    expect(merged.sourceId).toBe("new-source");
    expect(merged.firstSeenAt).toBe(earlier.firstSeenAt);
    expect(merged.lastSeenAt).toBe(current.lastSeenAt);
    expect(incidentWasVisibleOnDate(merged, "2026-08-21")).toBe(true);
  });
});
