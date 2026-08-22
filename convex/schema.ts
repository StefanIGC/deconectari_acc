import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const role = v.union(v.literal("user"), v.literal("admin"));
const category = v.union(
  v.literal("planned_notice"),
  v.literal("water_interruption"),
  v.literal("aqueduct_incident"),
  v.literal("sewer_incident"),
);

export default defineSchema({
  users: defineTable({
    username: v.string(),
    usernameNormalized: v.string(),
    passwordHash: v.string(),
    role,
    createdAt: v.number(),
  }).index("by_username", ["usernameNormalized"]),

  sessions: defineTable({
    tokenHash: v.string(),
    userId: v.id("users"),
    expiresAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_token_hash", ["tokenHash"])
    .index("by_user", ["userId"]),

  incidents: defineTable({
    sourceId: v.string(),
    category,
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
    active: v.boolean(),
    firstSeenAt: v.number(),
    lastSeenAt: v.number(),
    latitude: v.optional(v.number()),
    longitude: v.optional(v.number()),
    geocodeQuality: v.optional(v.union(v.literal("exact"), v.literal("approximate"))),
    geocodeDisplayName: v.optional(v.string()),
    sourceKind: v.optional(v.union(v.literal("acc"), v.literal("community"))),
    verificationStatus: v.optional(v.union(v.literal("verified"), v.literal("unverified"))),
    submittedBy: v.optional(v.id("users")),
    submittedByUsername: v.optional(v.string()),
    manuallyEdited: v.optional(v.boolean()),
    updatedAt: v.optional(v.number()),
    updatedBy: v.optional(v.id("users")),
    updatedByUsername: v.optional(v.string()),
  })
    .index("by_source_id", ["sourceId"])
    .index("by_active_category", ["active", "category"])
    .index("by_last_seen", ["lastSeenAt"]),

  incidentTombstones: defineTable({
    sourceId: v.string(),
    deletedBy: v.id("users"),
    deletedAt: v.number(),
  }).index("by_source_id", ["sourceId"]),

  scrapeRuns: defineTable({
    trigger: v.union(v.literal("scheduled"), v.literal("manual")),
    status: v.union(v.literal("success"), v.literal("failed")),
    startedAt: v.number(),
    completedAt: v.number(),
    recordsFound: v.number(),
    inserted: v.number(),
    updated: v.number(),
    deactivated: v.number(),
    error: v.optional(v.string()),
    requestedBy: v.optional(v.id("users")),
    sourceUrl: v.string(),
  }).index("by_completed_at", ["completedAt"]),

  geocodeCache: defineTable({
    queryNormalized: v.string(),
    latitude: v.number(),
    longitude: v.number(),
    displayName: v.string(),
    quality: v.union(v.literal("exact"), v.literal("approximate")),
    resolvedAt: v.number(),
  }).index("by_query", ["queryNormalized"]),

  serviceThrottle: defineTable({
    service: v.string(),
    nextAvailableAt: v.number(),
  }).index("by_service", ["service"]),

  savedAddresses: defineTable({
    userId: v.id("users"),
    label: v.string(),
    address: v.string(),
    addressNormalized: v.string(),
    displayName: v.string(),
    latitude: v.number(),
    longitude: v.number(),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_address", ["userId", "addressNormalized"]),

  comments: defineTable({
    incidentId: v.id("incidents"),
    userId: v.id("users"),
    body: v.string(),
    createdAt: v.number(),
  })
    .index("by_incident_created", ["incidentId", "createdAt"])
    .index("by_user_created", ["userId", "createdAt"])
    .index("by_created_at", ["createdAt"]),
});
