import { v } from "convex/values";
import { query, internalMutation } from "./_generated/server";
import { CATEGORY_LABELS, INCIDENT_CATEGORIES, type ParsedIncident, type StoredIncident } from "../shared/incident";
import { incidentLocationKey } from "../shared/geo";
import { incidentServiceDate, localDateKey, shouldBeCurrent } from "../shared/incidentTime";
import { normalizeText } from "../shared/text";

const categoryValidator = v.union(
  v.literal("planned_notice"),
  v.literal("water_interruption"),
  v.literal("aqueduct_incident"),
  v.literal("sewer_incident"),
);

const incidentValidator = v.object({
  sourceId: v.string(),
  category: categoryValidator,
  ticketNumber: v.string(),
  sector: v.string(),
  street: v.string(),
  house: v.string(),
  address: v.string(),
  reason: v.string(),
  status: v.string(),
  detectedAt: v.string(),
  disconnectedAt: v.string(),
  reconnectAt: v.string(),
  publishedAt: v.string(),
  affectedStreets: v.array(v.string()),
  tankerLocation: v.string(),
  drainLocation: v.string(),
  rawText: v.string(),
  rawCells: v.array(v.string()),
  sourceUrl: v.string(),
});

type StoredLocation = Pick<StoredIncident, "latitude" | "longitude" | "geocodeQuality" | "geocodeDisplayName">;
type LocationCandidate = Pick<
  StoredIncident,
  "address" | "sector" | "lastSeenAt" | "latitude" | "longitude" | "geocodeQuality" | "geocodeDisplayName"
>;

function reusableKnownLocations(incidents: LocationCandidate[]): Map<string, StoredLocation> {
  const locations = new Map<string, StoredLocation>();
  const newestFirst = [...incidents].sort((left, right) => right.lastSeenAt - left.lastSeenAt);
  for (const incident of newestFirst) {
    const key = incidentLocationKey(incident);
    const reusableQuality = incident.geocodeQuality === "exact" || (
      incident.geocodeQuality === "approximate" &&
      incident.geocodeDisplayName?.startsWith("Poziție aproximativă pe") === true
    );
    if (
      !key ||
      locations.has(key) ||
      !reusableQuality ||
      incident.latitude === undefined ||
      incident.longitude === undefined
    ) continue;
    locations.set(key, {
      latitude: incident.latitude,
      longitude: incident.longitude,
      geocodeQuality: incident.geocodeQuality,
      geocodeDisplayName: incident.geocodeDisplayName,
    });
  }
  return locations;
}

export const replaceSnapshot = internalMutation({
  args: {
    incidents: v.array(incidentValidator),
    trigger: v.union(v.literal("scheduled"), v.literal("manual")),
    startedAt: v.number(),
    requestedBy: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const today = localDateKey(args.startedAt);
    const current = await ctx.db.query("incidents").collect();
    const currentBySourceId = new Map(current.map((incident) => [incident.sourceId, incident]));
    const knownLocations = reusableKnownLocations(current);
    const tombstones = await ctx.db.query("incidentTombstones").collect();
    const deletedSourceIds = new Set(tombstones.map((tombstone) => tombstone.sourceId));
    const visibleIncoming = (args.incidents as ParsedIncident[]).filter((incident) => !deletedSourceIds.has(incident.sourceId));
    const incomingIds = new Set(visibleIncoming.map((incident) => incident.sourceId));
    let inserted = 0;
    let updated = 0;
    let deactivated = 0;

    for (const incident of visibleIncoming) {
      const existing = currentBySourceId.get(incident.sourceId);
      const inheritedLocation = knownLocations.get(incidentLocationKey(incident) ?? "");
      const incomingActive = shouldBeCurrent({
        ...incident,
        active: true,
        firstSeenAt: existing?.firstSeenAt ?? now,
        lastSeenAt: now,
      }, today);
      const active = existing?.manuallyEdited ? shouldBeCurrent(existing as StoredIncident, today) : incomingActive;
      if (existing) {
        if (existing.manuallyEdited) {
          await ctx.db.patch(existing._id, { active, lastSeenAt: now, sourceKind: "acc" });
        } else {
          await ctx.db.patch(existing._id, {
            ...incident,
            ...(existing.latitude === undefined || existing.longitude === undefined ? inheritedLocation : undefined),
            active,
            lastSeenAt: now,
            sourceKind: "acc",
            verificationStatus: "verified",
          });
        }
        if (existing.active && !active) deactivated += 1;
        updated += 1;
      } else {
        await ctx.db.insert("incidents", {
          ...incident,
          ...inheritedLocation,
          active,
          firstSeenAt: now,
          lastSeenAt: now,
          sourceKind: "acc",
          verificationStatus: "verified",
        });
        inserted += 1;
      }
    }

    for (const incident of current) {
      if (incident.active && incident.sourceKind !== "community" && !incomingIds.has(incident.sourceId)) {
        if (incident.category === "planned_notice" && shouldBeCurrent(incident as StoredIncident, today)) continue;
        await ctx.db.patch(incident._id, { active: false });
        deactivated += 1;
      }
    }

    await ctx.db.insert("scrapeRuns", {
      trigger: args.trigger,
      status: "success",
      startedAt: args.startedAt,
      completedAt: now,
      recordsFound: args.incidents.length,
      inserted,
      updated,
      deactivated,
      requestedBy: args.requestedBy,
      sourceUrl: "https://acc.md/disconnections",
    });

    return { recordsFound: args.incidents.length, inserted, updated, deactivated, completedAt: now };
  },
});

export const inheritKnownLocations = internalMutation({
  args: {},
  handler: async (ctx) => {
    const incidents = await ctx.db.query("incidents").collect();
    const knownLocations = reusableKnownLocations(incidents);
    let repaired = 0;
    for (const incident of incidents) {
      if (!incident.active || (incident.latitude !== undefined && incident.longitude !== undefined)) continue;
      const location = knownLocations.get(incidentLocationKey(incident) ?? "");
      if (!location) continue;
      await ctx.db.patch(incident._id, location);
      repaired += 1;
    }
    return { repaired };
  },
});

export const recordFailure = internalMutation({
  args: {
    trigger: v.union(v.literal("scheduled"), v.literal("manual")),
    startedAt: v.number(),
    error: v.string(),
    requestedBy: v.optional(v.id("users")),
  },
  handler: async (ctx, args) =>
    ctx.db.insert("scrapeRuns", {
      ...args,
      status: "failed",
      completedAt: Date.now(),
      recordsFound: 0,
      inserted: 0,
      updated: 0,
      deactivated: 0,
      sourceUrl: "https://acc.md/disconnections",
    }),
});

async function activeIncidents(ctx: any): Promise<StoredIncident[]> {
  return (await ctx.db
    .query("incidents")
    .filter((filter: any) => filter.eq(filter.field("active"), true))
    .collect()) as StoredIncident[];
}

export const list = query({
  args: {
    category: v.optional(categoryValidator),
    sector: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    let incidents = await activeIncidents(ctx);
    if (args.category) incidents = incidents.filter((incident) => incident.category === args.category);
    if (args.sector) incidents = incidents.filter((incident) => incident.sector === args.sector);
    return incidents.sort((a, b) => b.lastSeenAt - a.lastSeenAt);
  },
});

export const listAll = query({
  args: {},
  handler: async (ctx) => {
    const incidents = (await ctx.db.query("incidents").collect()) as StoredIncident[];
    const unique = new Map<string, StoredIncident>();
    for (const incident of incidents) {
      const logicalKey = [
        incident.category,
        normalizeText(incident.ticketNumber),
        normalizeText(incident.address),
        incidentServiceDate(incident) ?? "fara-data",
      ].join("|");
      const existing = unique.get(logicalKey);
      if (!existing || (incident.active && !existing.active) || (incident.active === existing.active && incident.lastSeenAt > existing.lastSeenAt)) {
        unique.set(logicalKey, incident);
      }
    }
    return [...unique.values()].sort((a, b) => b.lastSeenAt - a.lastSeenAt);
  },
});

export const summary = query({
  args: {},
  handler: async (ctx) => {
    const incidents = await activeIncidents(ctx);
    const latestRun = await ctx.db.query("scrapeRuns").withIndex("by_completed_at").order("desc").first();
    const byCategory = Object.fromEntries(INCIDENT_CATEGORIES.map((category) => [category, 0]));
    for (const incident of incidents) byCategory[incident.category] += 1;
    return {
      total: incidents.length,
      sectors: new Set(incidents.map((incident) => incident.sector).filter(Boolean)).size,
      byCategory,
      categoryLabels: CATEGORY_LABELS,
      latestRun,
    };
  },
});
