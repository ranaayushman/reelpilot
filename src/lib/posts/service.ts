import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { postEvents, posts, type Post, type PostStatus } from "@/db/schema";
import { canTransition, DELETABLE, EDITABLE, type Actor } from "./state";

export class TransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TransitionError";
  }
}

type PostPatch = Partial<typeof posts.$inferInsert>;

export interface TransitionInput {
  postId: string;
  from: PostStatus;
  to: PostStatus;
  actor: Actor;
  message: string;
  patch?: PostPatch;
  detail?: Record<string, unknown>;
  /** Restrict to a user's own post (multi-user safety). */
  userId?: string;
}

/**
 * The only way a post's status changes.
 * Uses a conditional UPDATE (`WHERE status = from`) so two workers, or a worker and a user
 * clicking at the same moment, can't both win. The loser gets a TransitionError.
 */
export async function transition(db: Db, input: TransitionInput): Promise<Post> {
  const { postId, from, to, actor, message, patch, detail, userId } = input;
  if (!canTransition(from, to, actor)) {
    throw new TransitionError(`${actor} cannot move a post from ${from} to ${to}`);
  }

  return db.transaction(async (tx) => {
    const conditions = [eq(posts.id, postId), eq(posts.status, from)];
    if (userId) conditions.push(eq(posts.userId, userId));

    const [updated] = await tx
      .update(posts)
      .set({ ...patch, status: to, updatedAt: new Date() })
      .where(and(...conditions))
      .returning();

    if (!updated) {
      throw new TransitionError(`Post ${postId} is no longer ${from}; refresh and try again`);
    }

    await tx.insert(postEvents).values({
      postId,
      fromStatus: from,
      toStatus: to,
      actor,
      message,
      detail: detail ?? null,
    });

    return updated;
  });
}

/** Adds an audit-log line without changing status. */
export async function logEvent(
  db: Db,
  postId: string,
  actor: Actor,
  message: string,
  detail?: Record<string, unknown>,
): Promise<void> {
  await db.insert(postEvents).values({ postId, actor, message, detail: detail ?? null });
}

export async function approvePost(db: Db, postId: string, userId: string): Promise<Post> {
  const [post] = await db
    .select()
    .from(posts)
    .where(and(eq(posts.id, postId), eq(posts.userId, userId)));
  if (!post) throw new TransitionError("Post not found");
  if (post.status !== "draft") throw new TransitionError("Only drafts can be approved");

  const problems = approvalProblems(post);
  if (problems.length) throw new TransitionError(problems.join(" "));

  return transition(db, {
    postId,
    userId,
    from: "draft",
    to: "approved",
    actor: "user",
    message: "Approved for publishing",
    patch: { approvedAt: new Date(), approvedBy: userId, attempts: 0, nextAttemptAt: null, failureReason: null },
  });
}

/** What still blocks approval. Shown in the UI so the user knows exactly what to fix. */
export function approvalProblems(post: Pick<Post, "videoR2Key" | "scheduledAt" | "igAccountId" | "caption">): string[] {
  const problems: string[] = [];
  if (!post.videoR2Key) problems.push("Add a video.");
  if (!post.igAccountId) problems.push("Choose an Instagram account.");
  if (!post.scheduledAt) problems.push("Set a publish time.");
  if (post.caption.length > 2200) problems.push("Caption is over Instagram's 2,200 character limit.");
  return problems;
}

export async function unapprovePost(db: Db, postId: string, userId: string, reason = "Moved back to draft"): Promise<Post> {
  return transition(db, {
    postId,
    userId,
    from: "approved",
    to: "draft",
    actor: "user",
    message: reason,
    patch: { approvedAt: null, approvedBy: null },
  });
}

export async function retryPost(db: Db, postId: string, userId: string): Promise<Post> {
  return transition(db, {
    postId,
    userId,
    from: "failed",
    to: "draft",
    actor: "user",
    message: "Sent back to draft for another attempt",
    patch: {
      approvedAt: null,
      approvedBy: null,
      attempts: 0,
      nextAttemptAt: null,
      lockedUntil: null,
      containerId: null, // a failed container can't be reused
      processingStartedAt: null,
    },
  });
}

export interface EditInput {
  title?: string | null;
  caption?: string;
  firstComment?: string | null;
  scheduledAt?: Date | null;
  aiGenerated?: boolean;
  igAccountId?: string | null;
  videoR2Key?: string | null;
  videoBytes?: number | null;
  dryRun?: boolean;
}

/**
 * Edits content. Editing an approved (or failed) post sends it back to draft,
 * because an approval only covers exactly what you saw when you approved it.
 */
export async function editPost(db: Db, postId: string, userId: string, edit: EditInput): Promise<Post> {
  const [post] = await db
    .select()
    .from(posts)
    .where(and(eq(posts.id, postId), eq(posts.userId, userId)));
  if (!post) throw new TransitionError("Post not found");
  if (!EDITABLE.includes(post.status)) {
    throw new TransitionError(`A ${post.status} post can't be edited`);
  }

  const patch: PostPatch = { ...edit };

  if (post.status === "draft") {
    const [updated] = await db
      .update(posts)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(posts.id, postId), eq(posts.status, "draft")))
      .returning();
    if (!updated) throw new TransitionError("Post changed while you were editing; refresh and try again");
    await logEvent(db, postId, "user", "Edited");
    return updated;
  }

  return transition(db, {
    postId,
    userId,
    from: post.status,
    to: "draft",
    actor: "user",
    message: post.status === "approved" ? "Edited, so approval was removed" : "Edited after failure; back to draft",
    patch: {
      ...patch,
      approvedAt: null,
      approvedBy: null,
      containerId: null,
      processingStartedAt: null,
      attempts: 0,
      nextAttemptAt: null,
    },
  });
}

export async function deletePost(db: Db, postId: string, userId: string): Promise<Post> {
  const [deleted] = await db
    .delete(posts)
    .where(and(eq(posts.id, postId), eq(posts.userId, userId), inArray(posts.status, [...DELETABLE])))
    .returning();
  if (!deleted) throw new TransitionError("Only drafts and failed posts can be deleted");
  return deleted;
}

/** Copies a post (e.g. after a dry run) into a fresh draft. The video is reused if it still exists. */
export async function duplicateAsDraft(db: Db, postId: string, userId: string): Promise<Post> {
  const [post] = await db
    .select()
    .from(posts)
    .where(and(eq(posts.id, postId), eq(posts.userId, userId)));
  if (!post) throw new TransitionError("Post not found");
  const [copy] = await db
    .insert(posts)
    .values({
      userId,
      igAccountId: post.igAccountId,
      title: post.title ? `${post.title} (copy)` : null,
      caption: post.caption,
      firstComment: post.firstComment,
      aiGenerated: post.aiGenerated,
      videoR2Key: post.videoR2Key,
      videoBytes: post.videoBytes,
      source: post.source,
      scheduledAt: null,
    })
    .returning();
  if (!copy) throw new Error("Insert failed");
  await logEvent(db, copy.id, "user", `Created as a copy of post ${post.id.slice(0, 8)}`);
  return copy;
}

export async function countPublishedSince(db: Db, igAccountId: string, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(posts)
    .where(
      and(
        eq(posts.igAccountId, igAccountId),
        eq(posts.status, "published"),
        eq(posts.dryRun, false),
        sql`${posts.publishedAt} >= ${since.toISOString()}`,
      ),
    );
  return row?.n ?? 0;
}
