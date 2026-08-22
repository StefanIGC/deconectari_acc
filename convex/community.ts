"use node";

import { v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { getSessionFromToken } from "./lib/session";

export const addComment = action({
  args: { token: v.string(), incidentId: v.id("incidents"), body: v.string() },
  handler: async (ctx, args): Promise<boolean> => {
    const session = await getSessionFromToken(ctx, args.token);
    if (!session) throw new Error("Autentifică-te pentru a comenta.");
    const body = args.body.trim();
    if (body.length < 2 || body.length > 500) throw new Error("Comentariul trebuie să aibă între 2 și 500 de caractere.");
    await ctx.runMutation(internal.comments.insertComment, {
      incidentId: args.incidentId,
      userId: session.userId,
      body,
    });
    return true;
  },
});
