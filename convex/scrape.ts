"use node";

import { v } from "convex/values";
import { action, internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { ACC_DISCONNECTIONS_URL, parseAccDisconnections } from "../shared/accParser";
import { requireAdminSession } from "./lib/session";

type RefreshResult = {
  recordsFound: number;
  inserted: number;
  updated: number;
  deactivated: number;
  completedAt: number;
};

async function fetchSnapshot() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch(ACC_DISCONNECTIONS_URL, {
      headers: {
        Accept: "text/html,application/xhtml+xml",
        "User-Agent": "ApaAproape/1.0 (+https://acc.md/disconnections; daily public-data refresh)",
      },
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
    return await ctx.runMutation(internal.incidents.replaceSnapshot, {
      incidents,
      trigger,
      startedAt,
      requestedBy,
    });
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

export const refreshNow = action({
  args: { sessionToken: v.string() },
  handler: async (ctx, args): Promise<RefreshResult> => {
    const session = await requireAdminSession(ctx, args.sessionToken);
    const result = await refresh(ctx, "manual", session.userId);
    await ctx.scheduler.runAfter(0, internal.geocoding.backfillMissing, { limit: 8, spacingMs: 1_100 });
    return result;
  },
});

export const scheduledRefresh = internalAction({
  args: {},
  handler: async (ctx): Promise<RefreshResult> => {
    const result = await refresh(ctx, "scheduled");
    await ctx.scheduler.runAfter(0, internal.geocoding.backfillMissing, { limit: 4, spacingMs: 15_000 });
    return result;
  },
});
