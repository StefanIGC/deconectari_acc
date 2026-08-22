"use node";

import { v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { getSessionFromToken } from "./lib/session";
import { normalizeText } from "../shared/text";
import type { SavedAddress } from "../shared/community";

async function requireSession(ctx: any, token: string) {
  const session = await getSessionFromToken(ctx, token);
  if (!session) throw new Error("Autentifică-te pentru a continua.");
  return session;
}

export const listSavedAddresses = action({
  args: { token: v.string() },
  handler: async (ctx, args): Promise<SavedAddress[]> => {
    const session = await requireSession(ctx, args.token);
    return ctx.runQuery(internal.userDataDb.listSavedAddresses, { userId: session.userId });
  },
});

export const saveAddress = action({
  args: {
    token: v.string(),
    label: v.string(),
    address: v.string(),
    displayName: v.string(),
    latitude: v.number(),
    longitude: v.number(),
  },
  handler: async (ctx, args): Promise<SavedAddress[]> => {
    const session = await requireSession(ctx, args.token);
    const address = args.address.trim();
    const label = args.label.trim() || address;
    if (address.length < 4 || address.length > 180 || label.length > 80) throw new Error("Adresa sau eticheta nu este validă.");
    if (!Number.isFinite(args.latitude) || !Number.isFinite(args.longitude)) throw new Error("Coordonatele nu sunt valide.");
    await ctx.runMutation(internal.userDataDb.saveAddress, {
      userId: session.userId,
      label,
      address,
      addressNormalized: normalizeText(address),
      displayName: args.displayName.slice(0, 300),
      latitude: args.latitude,
      longitude: args.longitude,
    });
    return ctx.runQuery(internal.userDataDb.listSavedAddresses, { userId: session.userId });
  },
});

export const removeAddress = action({
  args: { token: v.string(), addressId: v.id("savedAddresses") },
  handler: async (ctx, args): Promise<SavedAddress[]> => {
    const session = await requireSession(ctx, args.token);
    await ctx.runMutation(internal.userDataDb.removeAddress, { userId: session.userId, addressId: args.addressId });
    return ctx.runQuery(internal.userDataDb.listSavedAddresses, { userId: session.userId });
  },
});
