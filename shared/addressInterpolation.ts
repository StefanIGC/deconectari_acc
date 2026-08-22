export type NumberedAddressPoint = {
  latitude: number;
  longitude: number;
  house: string;
  localityDistance: number;
};

export type AddressEstimate = {
  latitude: number;
  longitude: number;
  method: "base" | "interpolated" | "extrapolated";
};

function baseNumber(value: string): number | null {
  const match = value.trim().match(/^(\d+)/);
  return match ? Number(match[1]) : null;
}

function isBaseHouse(value: string, number: number): boolean {
  return value.trim() === String(number);
}

function representativePoints(points: NumberedAddressPoint[]): Array<NumberedAddressPoint & { number: number }> {
  const groups = new Map<number, NumberedAddressPoint[]>();
  for (const point of points) {
    const number = baseNumber(point.house);
    if (number === null) continue;
    groups.set(number, [...(groups.get(number) ?? []), point]);
  }
  return [...groups.entries()]
    .map(([number, group]) => {
      group.sort((left, right) => {
        const byBase = Number(isBaseHouse(right.house, number)) - Number(isBaseHouse(left.house, number));
        return byBase || left.localityDistance - right.localityDistance;
      });
      return { ...group[0], number };
    })
    .sort((left, right) => left.number - right.number);
}

function between(target: number, lower: NumberedAddressPoint & { number: number }, upper: NumberedAddressPoint & { number: number }): AddressEstimate {
  const ratio = (target - lower.number) / (upper.number - lower.number);
  return {
    latitude: lower.latitude + (upper.latitude - lower.latitude) * ratio,
    longitude: lower.longitude + (upper.longitude - lower.longitude) * ratio,
    method: "interpolated",
  };
}

export function estimateNumberedAddress(targetHouse: string, points: NumberedAddressPoint[]): AddressEstimate | null {
  const target = baseNumber(targetHouse);
  if (target === null) return null;
  const representatives = representativePoints(points);
  const base = representatives.find((point) => point.number === target);
  if (base) return { latitude: base.latitude, longitude: base.longitude, method: "base" };

  const sameParity = representatives.filter((point) => point.number % 2 === target % 2);
  const candidates = sameParity.length >= 2 ? sameParity : representatives;
  const lower = candidates.filter((point) => point.number < target).at(-1);
  const upper = candidates.find((point) => point.number > target);
  if (lower && upper && upper.number - lower.number <= 24) return between(target, lower, upper);

  const anchors = target > (candidates.at(-1)?.number ?? target)
    ? candidates.slice(-2).reverse()
    : candidates.slice(0, 2);
  if (anchors.length !== 2) return null;
  const [near, far] = anchors;
  const outward = Math.abs(target - near.number);
  const anchorGap = Math.abs(near.number - far.number);
  const segmentSquared = (near.latitude - far.latitude) ** 2 + (near.longitude - far.longitude) ** 2;
  if (outward > 8 || anchorGap === 0 || anchorGap > 12 || segmentSquared > 0.004 ** 2) return null;
  const ratio = outward / anchorGap;
  return {
    latitude: near.latitude + (near.latitude - far.latitude) * ratio,
    longitude: near.longitude + (near.longitude - far.longitude) * ratio,
    method: "extrapolated",
  };
}
