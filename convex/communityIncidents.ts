"use node";

import { randomBytes } from "node:crypto";
import { v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { getSessionFromToken, requireAdminSession } from "./lib/session";
import type { IncidentDraft } from "../shared/incident";
import type { GeoPoint } from "../shared/geo";
import { normalizeText } from "../shared/text";
import { localDateKey } from "../shared/incidentTime";

const category = v.union(
  v.literal("planned_notice"),
  v.literal("water_interruption"),
  v.literal("aqueduct_incident"),
  v.literal("sewer_incident"),
);

const verification = v.union(v.literal("verified"), v.literal("unverified"));

const baseArgs = {
  category,
  ticketNumber: v.string(),
  sector: v.string(),
  address: v.string(),
  reason: v.string(),
  status: v.string(),
  detectedAt: v.string(),
  disconnectedAt: v.string(),
  reconnectAt: v.string(),
  affectedStreets: v.array(v.string()),
};

function cleanDraft(args: IncidentDraft, verificationStatus: "verified" | "unverified"): Required<IncidentDraft> {
  const cleaned = {
    category: args.category,
    ticketNumber: args.ticketNumber.trim(),
    sector: args.sector.trim(),
    address: args.address.trim(),
    reason: args.reason.trim(),
    status: args.status.trim(),
    detectedAt: args.detectedAt.trim(),
    disconnectedAt: args.disconnectedAt.trim(),
    reconnectAt: args.reconnectAt.trim(),
    affectedStreets: args.affectedStreets.map((street) => street.trim()).filter(Boolean),
    verificationStatus,
  };
  if (cleaned.address.length < 4 || cleaned.address.length > 180) throw new Error("Adresa trebuie să aibă între 4 și 180 de caractere.");
  if (cleaned.reason.length < 2 || cleaned.reason.length > 500) throw new Error("Detaliile trebuie să aibă între 2 și 500 de caractere.");
  if (cleaned.ticketNumber.length > 40 || cleaned.sector.length > 100 || cleaned.status.length > 120) throw new Error("Unul dintre câmpuri este prea lung.");
  if ([cleaned.detectedAt, cleaned.disconnectedAt, cleaned.reconnectAt].some((value) => value.length > 80)) throw new Error("Data sau ora nu este validă.");
  if (cleaned.affectedStreets.length > 20 || cleaned.affectedStreets.some((street) => street.length > 180)) throw new Error("Lista străzilor afectate este prea lungă.");
  return cleaned;
}

export const create = action({
  args: { token: v.string(), ...baseArgs },
  handler: async (ctx, args): Promise<any> => {
    const session = await getSessionFromToken(ctx, args.token);
    if (!session) throw new Error("Autentifică-te pentru a raporta o deconectare.");
    const { token: _token, ...input } = args;
    const cleaned = cleanDraft(input, "unverified");
    const sourceId = `community:${Date.now()}:${randomBytes(10).toString("hex")}`;
    const location: GeoPoint = await ctx.runAction(internal.geocoding.locateSubmittedAddress, {
      address: cleaned.address,
      sector: cleaned.sector,
      seed: sourceId,
    });
    const incidentId: any = await ctx.runMutation(internal.communityIncidentsDb.createIncident, {
      sourceId,
      userId: session.userId,
      username: session.username,
      draft: cleaned,
      location,
    });
    return incidentId;
  },
});

export const update = action({
  args: { token: v.string(), incidentId: v.id("incidents"), ...baseArgs, verificationStatus: verification },
  handler: async (ctx, args): Promise<boolean> => {
    const session = await requireAdminSession(ctx, args.token);
    const { token: _token, incidentId, ...input } = args;
    const cleaned = cleanDraft(input, input.verificationStatus);
    const existing: { address: string; active: boolean } | null = await ctx.runQuery(
      internal.communityIncidentsDb.getIncidentAddress,
      { incidentId },
    );
    if (!existing) throw new Error("Această sistare nu mai există.");
    const addressChanged = normalizeText(existing.address) !== normalizeText(cleaned.address);
    const location: GeoPoint | undefined = addressChanged
      ? await ctx.runAction(internal.geocoding.locateSubmittedAddress, {
          address: cleaned.address,
          sector: cleaned.sector,
          seed: String(incidentId),
        })
      : undefined;
    const result = await ctx.runMutation(internal.communityIncidentsDb.updateIncident, {
      incidentId,
      userId: session.userId,
      username: session.username,
      draft: cleaned,
      location,
    });
    void result;
    return true;
  },
});

export const remove = action({
  args: { token: v.string(), incidentId: v.id("incidents") },
  handler: async (ctx, args): Promise<boolean> => {
    const session = await requireAdminSession(ctx, args.token);
    await ctx.runMutation(internal.communityIncidentsDb.deleteIncident, {
      incidentId: args.incidentId,
      userId: session.userId,
    });
    return true;
  },
});

export const bulkRemove = action({
  args: {
    token: v.string(),
    scope: v.union(v.literal("today"), v.literal("all")),
  },
  handler: async (ctx, args): Promise<{ deleted: number; commentsDeleted: number; scope: "today" | "all" }> => {
    const session = await requireAdminSession(ctx, args.token);
    const date = localDateKey();
    let deleted = 0;
    let commentsDeleted = 0;
    let hasMore = true;

    while (hasMore) {
      const batch: { deleted: number; commentsDeleted: number; hasMore: boolean } = await ctx.runMutation(
        internal.communityIncidentsDb.deleteIncidentBatch,
        { scope: args.scope, date, userId: session.userId },
      );
      deleted += batch.deleted;
      commentsDeleted += batch.commentsDeleted;
      hasMore = batch.hasMore;
      if (batch.deleted === 0) break;
    }

    return { deleted, commentsDeleted, scope: args.scope };
  },
});
