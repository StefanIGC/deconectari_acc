import { describe, expect, it } from "vitest";
import { buildAddressSuggestions, matchIncidents } from "../shared/matching";
import { mockIncidents } from "../src/mockData";

describe("address matching", () => {
  it("matches Romanian addresses without requiring diacritics", () => {
    const matches = matchIncidents(mockIncidents, "Albisora 86/3");
    expect(matches[0]?.address).toContain("Albișoara");
    expect(matches[0]?.matchScore).toBeGreaterThanOrEqual(100);
    expect(matches[0]?.matchLevel).toBe("exact");
  });

  it("builds autocomplete suggestions from streets and sectors", () => {
    expect(buildAddressSuggestions(mockIncidents, "podgor")).toContain("str. Podgorenilor");
    expect(buildAddressSuggestions(mockIncidents, "risc").some((value) => value.includes("Rîșcani"))).toBe(true);
  });
});
