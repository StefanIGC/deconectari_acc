import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";

export const listSavedAddresses = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) =>
    ctx.db.query("savedAddresses").withIndex("by_user", (query) => query.eq("userId", args.userId)).order("desc").collect(),
});

export const saveAddress = internalMutation({
  args: {
    userId: v.id("users"),
    label: v.string(),
    address: v.string(),
    addressNormalized: v.string(),
    displayName: v.string(),
    latitude: v.number(),
    longitude: v.number(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("savedAddresses")
      .withIndex("by_user_address", (query) =>
        query.eq("userId", args.userId).eq("addressNormalized", args.addressNormalized),
      )
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, { ...args });
      return existing._id;
    }
    const saved = await ctx.db
      .query("savedAddresses")
      .withIndex("by_user", (query) => query.eq("userId", args.userId))
      .collect();
    if (saved.length >= 10) throw new Error("Poți salva cel mult 10 adrese.");
    return ctx.db.insert("savedAddresses", { ...args, createdAt: Date.now() });
  },
});

export const removeAddress = internalMutation({
  args: { userId: v.id("users"), addressId: v.id("savedAddresses") },
  handler: async (ctx, args) => {
    const address = await ctx.db.get(args.addressId);
    if (!address || address.userId !== args.userId) throw new Error("Adresa salvată nu a fost găsită.");
    await ctx.db.delete(address._id);
    return true;
  },
});
