import { describe, expect, it } from "vitest";
import {
  REMOTE_REFRESH_STALE_MS,
  remoteRetryDelayMs,
  shouldRefreshRemotely,
} from "../shared/refreshPolicy";

describe("remote refresh policy", () => {
  const now = Date.UTC(2026, 7, 22, 12);

  it("refreshes when no successful remote snapshot exists", () => {
    expect(shouldRefreshRemotely(null, now)).toBe(true);
  });

  it("keeps a recent successful snapshot and refreshes a stale one", () => {
    expect(shouldRefreshRemotely(now - REMOTE_REFRESH_STALE_MS + 1, now)).toBe(false);
    expect(shouldRefreshRemotely(now - REMOTE_REFRESH_STALE_MS, now)).toBe(true);
  });

  it("backs off subsequent remote retries", () => {
    expect(remoteRetryDelayMs(1)).toBe(15 * 60 * 1_000);
    expect(remoteRetryDelayMs(2)).toBe(30 * 60 * 1_000);
  });
});
