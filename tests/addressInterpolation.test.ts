import { describe, expect, it } from "vitest";
import { estimateNumberedAddress, type NumberedAddressPoint } from "../shared/addressInterpolation";

const point = (house: string, latitude: number, longitude: number, localityDistance = 0): NumberedAddressPoint => ({
  house,
  latitude,
  longitude,
  localityDistance,
});

describe("address number estimation", () => {
  it("uses the base building for a missing suffix", () => {
    expect(estimateNumberedAddress("9 B", [point("9", 47.1, 28.1), point("11", 47.2, 28.2)])).toEqual({
      latitude: 47.1,
      longitude: 28.1,
      method: "base",
    });
  });

  it("interpolates between nearby numbers on the same side", () => {
    expect(estimateNumberedAddress("11", [point("9", 47, 28), point("17", 47.008, 28.008)])).toEqual({
      latitude: 47.002,
      longitude: 28.002,
      method: "interpolated",
    });
  });

  it("allows a short extrapolation but rejects distant guesses", () => {
    const after = estimateNumberedAddress("17", [point("9", 47, 28), point("13", 47.001, 28.001)]);
    expect(after?.method).toBe("extrapolated");
    expect(after?.latitude).toBeCloseTo(47.002);
    expect(after?.longitude).toBeCloseTo(28.002);
    const before = estimateNumberedAddress("9", [point("12", 47.001, 28.001), point("20", 47, 28)]);
    expect(before?.method).toBe("extrapolated");
    expect(before?.latitude).toBeCloseTo(47.001375);
    expect(before?.longitude).toBeCloseTo(28.001375);
    expect(estimateNumberedAddress("35", [point("9", 47, 28), point("13", 47.001, 28.001)])).toBeNull();
  });
});
