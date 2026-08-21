"use node";

import { compare, hash } from "bcryptjs";
import { randomBytes } from "node:crypto";
import { v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { getSessionFromToken, hashSessionToken } from "./lib/session";

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;

type SessionResult = {
  token: string;
  expiresAt: number;
  username: string;
  role: "user" | "admin";
};

type SessionInfo = Omit<SessionResult, "token">;

function normalizeUsername(username: string): string {
  return username.trim().toLocaleLowerCase("ro");
}

function validateCredentials(username: string, password: string) {
  if (!/^[\p{L}\p{N}._-]{3,40}$/u.test(username)) {
    throw new Error("Numele de utilizator trebuie să aibă 3–40 de caractere.");
  }
  if (password.length < 5 || password.length > 128) {
    throw new Error("Parola trebuie să aibă cel puțin 5 caractere.");
  }
}

async function issueSession(
  ctx: any,
  user: { _id: any; username: string; role: "user" | "admin" },
): Promise<SessionResult> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = Date.now() + SESSION_TTL_MS;
  await ctx.runMutation(internal.authDb.createSession, {
    tokenHash: hashSessionToken(token),
    userId: user._id,
    expiresAt,
  });
  return { token, expiresAt, username: user.username, role: user.role };
}

export const register = action({
  args: { username: v.string(), password: v.string() },
  handler: async (ctx, args): Promise<SessionResult> => {
    const username = args.username.trim();
    const usernameNormalized = normalizeUsername(username);
    validateCredentials(username, args.password);
    if (usernameNormalized === "admin") throw new Error("Acest nume este rezervat.");

    const existing = await ctx.runQuery(internal.authDb.findUserByUsername, { usernameNormalized });
    if (existing) throw new Error("Acest nume de utilizator este deja folosit.");

    const userId: any = await ctx.runMutation(internal.authDb.createUser, {
      username,
      usernameNormalized,
      passwordHash: await hash(args.password, 12),
      role: "user",
    });
    if (!userId) throw new Error("Acest nume de utilizator este deja folosit.");

    return issueSession(ctx, { _id: userId, username, role: "user" });
  },
});

export const login = action({
  args: { username: v.string(), password: v.string() },
  handler: async (ctx, args): Promise<SessionResult> => {
    const usernameNormalized = normalizeUsername(args.username);
    validateCredentials(args.username.trim(), args.password);

    let user: any = await ctx.runQuery(internal.authDb.findUserByUsername, { usernameNormalized });

    if (!user && usernameNormalized === "admin" && args.password === "admin") {
      const passwordHash = await hash("admin", 12);
      const userId: any = await ctx.runMutation(internal.authDb.createUser, {
        username: "admin",
        usernameNormalized: "admin",
        passwordHash,
        role: "admin",
      });
      user = userId
        ? { _id: userId, username: "admin", role: "admin" as const, passwordHash }
        : await ctx.runQuery(internal.authDb.findUserByUsername, { usernameNormalized });
    }

    if (!user || !(await compare(args.password, user.passwordHash))) {
      throw new Error("Numele de utilizator sau parola nu este corectă.");
    }

    return issueSession(ctx, user);
  },
});

export const me = action({
  args: { token: v.string() },
  handler: async (ctx, args): Promise<SessionInfo | null> => {
    const session = await getSessionFromToken(ctx, args.token);
    if (!session) return null;
    return {
      username: session.username,
      role: session.role,
      expiresAt: session.expiresAt,
    };
  },
});

export const logout = action({
  args: { token: v.string() },
  handler: async (ctx, args): Promise<boolean> => {
    await ctx.runMutation(internal.authDb.deleteSession, {
      tokenHash: hashSessionToken(args.token),
    });
    return true;
  },
});
