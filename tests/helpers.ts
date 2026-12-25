import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { randomBytes } from "node:crypto";
import type { Db } from "@/db";
import * as schema from "@/db/schema";
import { encryptToken } from "@/lib/crypto";
import type { VideoStore } from "@/lib/r2";

process.env.TOKEN_ENC_KEY = randomBytes(32).toString("base64");

export async function testDb(): Promise<Db> {
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: "./drizzle" });
  return db as unknown as Db;
}

export async function seed(db: Db) {
  const [user] = await db.insert(schema.users).values({ email: "me@example.com" }).returning();
  const enc = encryptToken("real-token-abc");
  const [account] = await db
    .insert(schema.igAccounts)
    .values({
      userId: user!.id,
      igUserId: "1789",
      username: "whatifvoid.stories",
      tokenCiphertext: enc.ciphertext,
      tokenIv: enc.iv,
      tokenTag: enc.tag,
      keyVersion: enc.keyVersion,
      tokenExpiresAt: new Date(Date.now() + 50 * 86400_000),
      tokenRefreshedAt: new Date(Date.now() - 10 * 86400_000),
    })
    .returning();
  return { user: user!, account: account! };
}

export async function draft(db: Db, userId: string, accountId: string, overrides: Partial<typeof schema.posts.$inferInsert> = {}) {
  const [p] = await db
    .insert(schema.posts)
    .values({
      userId,
      igAccountId: accountId,
      caption: "In this college everyone is getting placed",
      firstComment: "Follow for part 2",
      scheduledAt: new Date("2026-12-10T03:30:00Z"),
      videoR2Key: `videos/${userId}/a.mp4`,
      ...overrides,
    })
    .returning();
  return p!;
}

export function memoryVideos(): VideoStore & { deleted: string[] } {
  const deleted: string[] = [];
  return {
    deleted,
    presignGet: async (key) => `https://r2.example/${key}?sig=x`,
    presignPut: async (key) => ({ url: `https://r2.example/${key}?put=x`, headers: {} }),
    maxBytes: 50 * 1024 * 1024,
    delete: async (key) => {
      deleted.push(key);
    },
  };
}
