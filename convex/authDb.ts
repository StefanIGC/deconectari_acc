import { internalMutation, internalQuery } from "./_generated/server";
import { v } from "convex/values";

export const findUserByUsername = internalQuery({
  args: { usernameNormalized: v.string() },
  handler: async (ctx, args) =>
    ctx.db
      .query("users")
      .withIndex("by_username", (query) => query.eq("usernameNormalized", args.usernameNormalized))
      .unique(),
});

export const createUser = internalMutation({
  args: {
    username: v.string(),
    usernameNormalized: v.string(),
    passwordHash: v.string(),
    role: v.union(v.literal("user"), v.literal("admin")),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("users")
      .withIndex("by_username", (query) => query.eq("usernameNormalized", args.usernameNormalized))
      .unique();
    if (existing) return null;
    return ctx.db.insert("users", { ...args, createdAt: Date.now() });
  },
});

export const createSession = internalMutation({
  args: {
    tokenHash: v.string(),
    userId: v.id("users"),
    expiresAt: v.number(),
  },
  handler: async (ctx, args) =>
    ctx.db.insert("sessions", {
      ...args,
      createdAt: Date.now(),
    }),
});

export const getSession = internalQuery({
  args: { tokenHash: v.string() },
  handler: async (ctx, args) => {
    const session = await ctx.db
      .query("sessions")
      .withIndex("by_token_hash", (query) => query.eq("tokenHash", args.tokenHash))
      .unique();
    if (!session || session.expiresAt <= Date.now()) return null;
    const user = await ctx.db.get(session.userId);
    if (!user) return null;
    return {
      sessionId: session._id,
      userId: user._id,
      username: user.username,
      role: user.role,
      expiresAt: session.expiresAt,
    };
  },
});

export const deleteSession = internalMutation({
  args: { tokenHash: v.string() },
  handler: async (ctx, args) => {
    const session = await ctx.db
      .query("sessions")
      .withIndex("by_token_hash", (query) => query.eq("tokenHash", args.tokenHash))
      .unique();
    if (session) await ctx.db.delete(session._id);
  },
});

