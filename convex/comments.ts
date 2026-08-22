import { v } from "convex/values";
import { internalMutation, query } from "./_generated/server";
import type { IncidentComment } from "../shared/community";

export const listForActiveIncidents = query({
  args: {},
  handler: async (ctx): Promise<IncidentComment[]> => {
    const comments = await ctx.db.query("comments").withIndex("by_created_at").order("desc").take(500);
    const result: IncidentComment[] = [];
    for (const comment of comments) {
      const [user, incident] = await Promise.all([ctx.db.get(comment.userId), ctx.db.get(comment.incidentId)]);
      if (!user || !incident || !incident.active) continue;
      result.push({
        _id: comment._id,
        incidentId: incident._id,
        sourceId: incident.sourceId,
        username: user.username,
        role: user.role,
        body: comment.body,
        createdAt: comment.createdAt,
      });
    }
    return result;
  },
});

export const insertComment = internalMutation({
  args: { incidentId: v.id("incidents"), userId: v.id("users"), body: v.string() },
  handler: async (ctx, args) => {
    const incident = await ctx.db.get(args.incidentId);
    if (!incident || !incident.active) throw new Error("Această sistare nu mai este activă.");
    const latest = await ctx.db
      .query("comments")
      .withIndex("by_user_created", (query) => query.eq("userId", args.userId))
      .order("desc")
      .first();
    if (latest && Date.now() - latest.createdAt < 8_000) throw new Error("Așteaptă câteva secunde înainte de alt comentariu.");
    return ctx.db.insert("comments", { ...args, createdAt: Date.now() });
  },
});
