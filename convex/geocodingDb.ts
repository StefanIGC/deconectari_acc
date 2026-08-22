import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";

export const getCached = internalQuery({
  args: { queryNormalized: v.string() },
  handler: async (ctx, args) =>
    ctx.db
      .query("geocodeCache")
      .withIndex("by_query", (query) => query.eq("queryNormalized", args.queryNormalized))
      .unique(),
});

export const saveCached = internalMutation({
  args: {
    queryNormalized: v.string(),
    latitude: v.number(),
    longitude: v.number(),
    displayName: v.string(),
    quality: v.union(v.literal("exact"), v.literal("approximate")),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("geocodeCache")
      .withIndex("by_query", (query) => query.eq("queryNormalized", args.queryNormalized))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, { ...args, resolvedAt: Date.now() });
      return existing._id;
    }
    return ctx.db.insert("geocodeCache", { ...args, resolvedAt: Date.now() });
  },
});

export const reserveRequest = internalMutation({
  args: { spacingMs: v.number() },
  handler: async (ctx, args) => {
    const service = "nominatim";
    const now = Date.now();
    const existing = await ctx.db
      .query("serviceThrottle")
      .withIndex("by_service", (query) => query.eq("service", service))
      .unique();
    const reservedAt = Math.max(now, existing?.nextAvailableAt ?? now);
    const nextAvailableAt = reservedAt + Math.max(1_100, args.spacingMs);
    if (existing) await ctx.db.patch(existing._id, { nextAvailableAt });
    else await ctx.db.insert("serviceThrottle", { service, nextAvailableAt });
    return Math.max(0, reservedAt - now);
  },
});

export const listMissingIncidents = internalQuery({
  args: { limit: v.number(), includeApproximate: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const active = await ctx.db
      .query("incidents")
      .filter((filter) => filter.eq(filter.field("active"), true))
      .collect();
    return active
      .filter(
        (incident) =>
          incident.latitude === undefined ||
          incident.longitude === undefined ||
          (args.includeApproximate === true && incident.geocodeQuality === "approximate"),
      )
      .sort((left, right) => {
        const leftMissing = left.latitude === undefined || left.longitude === undefined;
        const rightMissing = right.latitude === undefined || right.longitude === undefined;
        if (leftMissing !== rightMissing) return leftMissing ? -1 : 1;
        return right.lastSeenAt - left.lastSeenAt;
      })
      .slice(0, Math.max(0, Math.floor(args.limit)));
  },
});

export const listIncidentsBySourceIds = internalQuery({
  args: { sourceIds: v.array(v.string()) },
  handler: async (ctx, args) => {
    const incidents = [];
    for (const sourceId of args.sourceIds) {
      const incident = await ctx.db.query("incidents").withIndex("by_source_id", (query) => query.eq("sourceId", sourceId)).first();
      if (incident) incidents.push(incident);
    }
    return incidents;
  },
});

export const latestSuccessfulSnapshotAt = internalQuery({
  args: {},
  handler: async (ctx) => {
    const run = await ctx.db
      .query("scrapeRuns")
      .order("desc")
      .filter((filter) => filter.eq(filter.field("status"), "success"))
      .first();
    return run?.completedAt ?? null;
  },
});

export const setIncidentLocation = internalMutation({
  args: {
    incidentId: v.id("incidents"),
    latitude: v.number(),
    longitude: v.number(),
    geocodeQuality: v.union(v.literal("exact"), v.literal("approximate")),
    geocodeDisplayName: v.string(),
  },
  handler: async (ctx, args) => {
    const { incidentId, ...location } = args;
    await ctx.db.patch(incidentId, location);
  },
});
