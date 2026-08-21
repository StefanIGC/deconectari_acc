"use node";

import { createHash } from "node:crypto";
import { internal } from "../_generated/api";

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export type SessionRecord = {
  sessionId: any;
  userId: any;
  username: string;
  role: "user" | "admin";
  expiresAt: number;
};

export async function getSessionFromToken(ctx: any, token: string): Promise<SessionRecord | null> {
  if (!token) return null;
  return ctx.runQuery(internal.authDb.getSession, {
    tokenHash: hashSessionToken(token),
  });
}

export async function requireAdminSession(ctx: any, token: string): Promise<SessionRecord> {
  const session = await getSessionFromToken(ctx, token);
  if (!session || session.role !== "admin") {
    throw new Error("Este necesar un cont de administrator.");
  }
  return session;
}
