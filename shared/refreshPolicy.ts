export const REMOTE_REFRESH_STALE_MS = 26 * 60 * 60 * 1_000;

export function shouldRefreshRemotely(
  latestSuccessAt: number | null,
  now = Date.now(),
): boolean {
  return latestSuccessAt === null || now - latestSuccessAt >= REMOTE_REFRESH_STALE_MS;
}

export function remoteRetryDelayMs(attempt: number): number {
  return 15 * 60 * 1_000 * Math.max(1, Math.floor(attempt));
}
