import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { normalizeText } from "../shared/text";
import { incidentBelongsToDate } from "../shared/incidentTime";
import type { StoredIncident } from "../shared/incident";

const category = v.union(
  v.literal("planned_notice"),
  v.literal("water_interruption"),
  v.literal("aqueduct_incident"),
  v.literal("sewer_incident"),
);

const verification = v.union(v.literal("verified"), v.literal("unverified"));

const draft = v.object({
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
  verificationStatus: verification,
});

const location = v.object({
  latitude: v.number(),
  longitude: v.number(),
  displayName: v.string(),
  quality: v.union(v.literal("exact"), v.literal("approximate")),
});

export const getIncidentAddress = internalQuery({
  args: { incidentId: v.id("incidents") },
  handler: async (ctx, args) => {
    const incident = await ctx.db.get(args.incidentId);
    return incident ? { address: incident.address, active: incident.active } : null;
  },
});

export const createIncident = internalMutation({
  args: {
    sourceId: v.string(),
    userId: v.id("users"),
    username: v.string(),
    draft,
    location,
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    return ctx.db.insert("incidents", {
      sourceId: args.sourceId,
      category: args.draft.category,
      ticketNumber: args.draft.ticketNumber,
      sector: args.draft.sector,
      street: args.draft.address,
      house: "",
      address: args.draft.address,
      reason: args.draft.reason,
      status: args.draft.status,
      detectedAt: args.draft.detectedAt,
      disconnectedAt: args.draft.disconnectedAt,
      reconnectAt: args.draft.reconnectAt,
      publishedAt: args.draft.detectedAt,
      affectedStreets: args.draft.affectedStreets,
      tankerLocation: "",
      drainLocation: "",
      rawText: [args.draft.address, args.draft.reason, args.draft.status].filter(Boolean).join(" | "),
      rawCells: [],
      sourceUrl: "https://apa-aproape.stefanchiciuc.workers.dev/",
      active: true,
      firstSeenAt: now,
      lastSeenAt: now,
      sourceKind: "community",
      verificationStatus: "unverified",
      submittedBy: args.userId,
      submittedByUsername: args.username,
      manuallyEdited: false,
      updatedAt: now,
      updatedBy: args.userId,
      updatedByUsername: args.username,
      latitude: args.location.latitude,
      longitude: args.location.longitude,
      geocodeQuality: args.location.quality,
      geocodeDisplayName: args.location.displayName,
    });
  },
});

export const updateIncident = internalMutation({
  args: {
    incidentId: v.id("incidents"),
    userId: v.id("users"),
    username: v.string(),
    draft,
    location: v.optional(location),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.incidentId);
    if (!existing) throw new Error("Această sistare nu mai există.");
    const addressChanged = normalizeText(existing.address) !== normalizeText(args.draft.address);
    await ctx.db.patch(existing._id, {
      category: args.draft.category,
      ticketNumber: args.draft.ticketNumber,
      sector: args.draft.sector,
      address: args.draft.address,
      reason: args.draft.reason,
      status: args.draft.status,
      detectedAt: args.draft.detectedAt,
      disconnectedAt: args.draft.disconnectedAt,
      reconnectAt: args.draft.reconnectAt,
      affectedStreets: args.draft.affectedStreets,
      rawText: [args.draft.address, args.draft.reason, args.draft.status].filter(Boolean).join(" | "),
      verificationStatus: args.draft.verificationStatus,
      manuallyEdited: true,
      updatedAt: Date.now(),
      updatedBy: args.userId,
      updatedByUsername: args.username,
      ...(addressChanged && args.location
        ? {
            street: args.draft.address,
            house: "",
            latitude: args.location.latitude,
            longitude: args.location.longitude,
            geocodeQuality: args.location.quality,
            geocodeDisplayName: args.location.displayName,
          }
        : {}),
    });
    return { incidentId: existing._id, addressChanged };
  },
});

export const deleteIncident = internalMutation({
  args: { incidentId: v.id("incidents"), userId: v.id("users") },
  handler: async (ctx, args) => {
    const incident = await ctx.db.get(args.incidentId);
    if (!incident) throw new Error("Sistarea nu mai există.");
    const tombstone = await ctx.db
      .query("incidentTombstones")
      .withIndex("by_source_id", (query) => query.eq("sourceId", incident.sourceId))
      .unique();
    if (!tombstone) {
      await ctx.db.insert("incidentTombstones", {
        sourceId: incident.sourceId,
        deletedBy: args.userId,
        deletedAt: Date.now(),
      });
    }
    const comments = await ctx.db
      .query("comments")
      .withIndex("by_incident_created", (query) => query.eq("incidentId", incident._id))
      .collect();
    for (const comment of comments) await ctx.db.delete(comment._id);
    await ctx.db.delete(incident._id);
    return true;
  },
});

export const deleteIncidentBatch = internalMutation({
  args: {
    scope: v.union(v.literal("today"), v.literal("all")),
    date: v.string(),
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const incidents = await ctx.db.query("incidents").collect();
    const matching = incidents.filter((incident) =>
      args.scope === "all" || incidentBelongsToDate(incident as StoredIncident, args.date),
    );
    const targets = matching.slice(0, 100);
    let commentsDeleted = 0;

    for (const incident of targets) {
      const tombstone = await ctx.db
        .query("incidentTombstones")
        .withIndex("by_source_id", (query) => query.eq("sourceId", incident.sourceId))
        .unique();
      if (!tombstone) {
        await ctx.db.insert("incidentTombstones", {
          sourceId: incident.sourceId,
          deletedBy: args.userId,
          deletedAt: Date.now(),
        });
      }
      const comments = await ctx.db
        .query("comments")
        .withIndex("by_incident_created", (query) => query.eq("incidentId", incident._id))
        .collect();
      for (const comment of comments) await ctx.db.delete(comment._id);
      commentsDeleted += comments.length;
      await ctx.db.delete(incident._id);
    }

    return {
      deleted: targets.length,
      commentsDeleted,
      hasMore: matching.length > targets.length,
    };
  },
});
