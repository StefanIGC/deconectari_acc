import { describe, expect, it } from "vitest";
import type { StoredIncident } from "../shared/incident";
import { extractDateKeys, formatServiceDate, incidentPeriod } from "../shared/incidentTime";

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
});
