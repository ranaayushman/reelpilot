import { and, desc, eq, gte, inArray, max, or } from "drizzle-orm";
import { getDb } from "@/db";
import { igAccounts, postEvents, posts, type Post } from "@/db/schema";

export function postTitle(p: Pick<Post, "title" | "caption">) {
  if (p.title) return p.title;
  const first = p.caption.split("\n").find((l) => l.trim());
  if (!first) return "Untitled reel";
  return first.length > 70 ? `${first.slice(0, 68)}…` : first;
}

export async function scheduleData(userId: string) {
  const db = getDb();
  const since = new Date(Date.now() - 14 * 86400_000);

  const [accounts, open, recent, lastWorker] = await Promise.all([
    db.select().from(igAccounts).where(eq(igAccounts.userId, userId)),
    db
      .select()
      .from(posts)
      .where(and(eq(posts.userId, userId), inArray(posts.status, ["draft", "approved", "uploading", "processing"])))
      .orderBy(posts.scheduledAt),
    db
      .select()
      .from(posts)
      .where(
        and(
          eq(posts.userId, userId),
          or(
            and(eq(posts.status, "published"), gte(posts.publishedAt, since)),
            and(eq(posts.status, "failed"), gte(posts.updatedAt, since)),
          ),
        ),
      )
      .orderBy(desc(posts.updatedAt))
      .limit(30),
    db
      .select({ at: max(postEvents.createdAt) })
      .from(postEvents)
      .innerJoin(posts, eq(posts.id, postEvents.postId))
      .where(and(eq(posts.userId, userId), eq(postEvents.actor, "worker"))),
  ]);

  const dayAgo = Date.now() - 86400_000;
  const postedLast24h = recent.filter((p) => p.status === "published" && !p.dryRun && p.publishedAt && p.publishedAt.getTime() > dayAgo).length;

  return {
    accounts,
    drafts: open.filter((p) => p.status === "draft").sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
    failed: recent.filter((p) => p.status === "failed"),
    scheduled: open.filter((p) => p.status !== "draft"),
    published: recent.filter((p) => p.status === "published"),
    postedLast24h,
    lastWorkerAt: lastWorker[0]?.at ?? null,
  };
}

export async function postDetail(userId: string, postId: string) {
  const db = getDb();
  const [post] = await db
    .select()
    .from(posts)
    .where(and(eq(posts.id, postId), eq(posts.userId, userId)));
  if (!post) return null;
  const [events, accounts] = await Promise.all([
    db.select().from(postEvents).where(eq(postEvents.postId, postId)).orderBy(desc(postEvents.createdAt)),
    db.select().from(igAccounts).where(eq(igAccounts.userId, userId)),
  ]);
  return { post, events, accounts };
}

export function tokenDaysLeft(expiresAt: Date) {
  return Math.floor((expiresAt.getTime() - Date.now()) / 86400_000);
}
