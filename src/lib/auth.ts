import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { apiKeys, users, type User } from "@/db/schema";
import { sha256Hex } from "@/lib/crypto";
import { allowedEmails } from "@/lib/env";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * Local preview without Supabase: `next dev` with DEV_AUTH_EMAIL set.
 * NODE_ENV is always "production" in `next build`/Vercel, so this can't switch on in a deployment.
 */
export function devAuthEmail(): string | null {
  if (process.env.NODE_ENV !== "development") return null;
  return process.env.DEV_AUTH_EMAIL?.toLowerCase() || null;
}

async function upsertUser(email: string, authId: string | null): Promise<User | null> {
  const db = getDb();
  const [existing] = await db.select().from(users).where(eq(users.email, email));
  if (existing) {
    if (authId && !existing.authId) {
      await db.update(users).set({ authId }).where(eq(users.id, existing.id));
    }
    return existing;
  }
  const [created] = await db.insert(users).values({ email, authId }).returning();
  return created ?? null;
}

/** The signed-in dashboard user, or null. Enforces the email allowlist. */
export async function currentUser(): Promise<User | null> {
  const dev = devAuthEmail();
  if (dev) return upsertUser(dev, null);

  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getUser();
  const authUser = data.user;
  if (!authUser?.email) return null;

  const email = authUser.email.toLowerCase();
  if (!allowedEmails().includes(email)) return null;

  return upsertUser(email, authUser.id);
}

export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect("/login?error=not_allowed");
  return user;
}

/** For machine callers (GitHub Action). Header: `Authorization: Bearer rp_...` */
export async function userFromApiKey(request: Request): Promise<User | null> {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(rp_[A-Za-z0-9_-]{20,})$/.exec(header);
  if (!match) return null;
  const db = getDb();
  const [row] = await db
    .select({ key: apiKeys, user: users })
    .from(apiKeys)
    .innerJoin(users, eq(users.id, apiKeys.userId))
    .where(eq(apiKeys.keyHash, sha256Hex(match[1]!)));
  if (!row || row.key.revokedAt) return null;
  await db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, row.key.id));
  return row.user;
}
