"use node";

import { v } from "convex/values";
import { action, internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { ACC_DISCONNECTIONS_URL, ACC_FETCH_HEADERS, parseAccDisconnections } from "../shared/accParser";
import { remoteRetryDelayMs, shouldRefreshRemotely } from "../shared/refreshPolicy";
import { requireAdminSession } from "./lib/session";

type RefreshResult = {
  recordsFound: number;
  inserted: number;
  updated: number;
  deactivated: number;
  completedAt: number;
};

type FreshnessResult = {
  refreshed: boolean;
  latestSuccessAt: number | null;
  result?: RefreshResult;
};

const MAX_REMOTE_ATTEMPTS = 3;

async function fetchSnapshot() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch(ACC_DISCONNECTIONS_URL, {
      headers: ACC_FETCH_HEADERS,
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`ACC a răspuns cu statutul ${response.status}.`);
    const incidents = parseAccDisconnections(await response.text());
    if (incidents.length === 0) throw new Error("Pagina ACC nu a furnizat niciun incident recunoscut.");
    return incidents;
  } finally {
    clearTimeout(timeout);
  }
}

async function refresh(
  ctx: any,
  trigger: "scheduled" | "manual",
  requestedBy?: any,
): Promise<RefreshResult> {
  const startedAt = Date.now();
  try {
    const incidents = await fetchSnapshot();
    const result: RefreshResult = await ctx.runMutation(internal.incidents.replaceSnapshot, {
      incidents,
      trigger,
      startedAt,
      requestedBy,
    });
    await ctx.scheduler.runAfter(0, internal.geocoding.analyzeSnapshotQueue, {
      sourceIds: incidents.map((incident) => incident.sourceId),
      snapshotAt: result.completedAt,
      attempt: 0,
    });
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Eroare necunoscută la actualizare.";
    await ctx.runMutation(internal.incidents.recordFailure, {
      trigger,
      startedAt,
      error: message,
      requestedBy,
    });
    throw new Error(message);
  }
}

async function refreshRemotely(ctx: any, attempt: number): Promise<RefreshResult> {
  try {
    return await refresh(ctx, "scheduled");
  } catch (error) {
    const nextAttempt = Math.max(0, Math.floor(attempt)) + 1;
    if (nextAttempt < MAX_REMOTE_ATTEMPTS) {
      await ctx.scheduler.runAfter(
        remoteRetryDelayMs(nextAttempt),
        internal.scrape.retryScheduledRefresh,
        { attempt: nextAttempt },
      );
    }
    throw error;
  }
}

export const refreshNow = action({
  args: { sessionToken: v.string() },
  handler: async (ctx, args): Promise<RefreshResult> => {
    const session = await requireAdminSession(ctx, args.sessionToken);
    return refresh(ctx, "manual", session.userId);
  },
});

export const scheduledRefresh = internalAction({
  args: {},
  handler: async (ctx): Promise<RefreshResult> => refreshRemotely(ctx, 0),
});

export const retryScheduledRefresh = internalAction({
  args: { attempt: v.number() },
  handler: async (ctx, args): Promise<RefreshResult> => refreshRemotely(ctx, args.attempt),
});

export const ensureFresh = internalAction({
  args: {},
  handler: async (ctx): Promise<FreshnessResult> => {
    const latestSuccessAt: number | null = await ctx.runQuery(
      internal.geocodingDb.latestSuccessfulSnapshotAt,
      {},
    );
    if (!shouldRefreshRemotely(latestSuccessAt)) {
      return { refreshed: false, latestSuccessAt };
    }
    const result = await refreshRemotely(ctx, 0);
    return { refreshed: true, latestSuccessAt: result.completedAt, result };
  },
});
