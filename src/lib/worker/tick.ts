import { and, asc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { igAccounts, posts, type IgAccount, type Post } from "@/db/schema";
import { decryptToken } from "@/lib/crypto";
import { MetaError, type MetaClient } from "@/lib/meta/types";
import type { VideoStore } from "@/lib/r2";
import { logEvent, transition } from "@/lib/posts/service";

export const BATCH_SIZE = 5;
export const LOCK_MINUTES = 4;
export const MAX_ATTEMPTS = 3;
/** Minutes to wait before attempt 2, 3 ... */
export const BACKOFF_MINUTES = [5, 10, 20];
/** Presigned GET lifetime. Meta fetches the video once when the container is created. */
export const VIDEO_URL_TTL_SECONDS = 2 * 60 * 60;
/** Instagram expires an unpublished container after 24 h. */
export const CONTAINER_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface WorkerDeps {
  db: Db;
  realMeta: MetaClient;
  fakeMeta: MetaClient;
  videos: VideoStore;
  globalDryRun: boolean;
  now?: () => Date;
}

export interface TickResult {
  claimed: number;
  outcomes: { postId: string; result: string }[];
}

/**
 * One scheduler tick. Safe to run concurrently and safe to re-run after a crash:
 * - claiming uses FOR UPDATE SKIP LOCKED plus a short lease (locked_until)
 * - every step is resumable from the post's saved state
 * - publish is never called twice for the same container
 */
export async function runTick(deps: WorkerDeps): Promise<TickResult> {
  const now = deps.now?.() ?? new Date();
  const claimedPosts = await claimDuePosts(deps.db, now);
  const outcomes: TickResult["outcomes"] = [];

  for (const post of claimedPosts) {
    try {
      const result = await processPost(deps, post, now);
      outcomes.push({ postId: post.id, result });
    } catch (err) {
      // processPost handles expected errors itself; this is a last-resort guard so one bad
      // post can't stop the rest of the batch.
      outcomes.push({ postId: post.id, result: `error: ${(err as Error).message}` });
      await logEvent(deps.db, post.id, "worker", "Unexpected worker error; will retry next tick", {
        error: (err as Error).message,
      }).catch(() => undefined);
    } finally {
      await deps.db.update(posts).set({ lockedUntil: null }).where(eq(posts.id, post.id));
    }
  }

  return { claimed: claimedPosts.length, outcomes };
}

async function claimDuePosts(db: Db, now: Date): Promise<Post[]> {
  const nowIso = now.toISOString();
  const leaseUntil = new Date(now.getTime() + LOCK_MINUTES * 60_000);

  return db.transaction(async (tx) => {
    const due = await tx
      .select({ id: posts.id })
      .from(posts)
      .where(
        and(
          or(
            // Approved posts whose time has come (and that aren't backing off)
            and(eq(posts.status, "approved"), lte(posts.scheduledAt, now)),
            // Posts already in flight (resume after a crash or between polling ticks)
            inArray(posts.status, ["uploading", "processing"]),
          ),
          or(isNull(posts.nextAttemptAt), lte(posts.nextAttemptAt, now)),
          or(isNull(posts.lockedUntil), sql`${posts.lockedUntil} < ${nowIso}`),
          // Belt and braces: the DB CHECK constraint already guarantees this.
          sql`${posts.approvedAt} is not null`,
        ),
      )
      .orderBy(asc(posts.scheduledAt))
      .limit(BATCH_SIZE)
      .for("update", { skipLocked: true });

    if (due.length === 0) return [];

    return tx
      .update(posts)
      .set({ lockedUntil: leaseUntil })
      .where(inArray(posts.id, due.map((d) => d.id)))
      .returning();
  });
}

async function processPost(deps: WorkerDeps, initial: Post, now: Date): Promise<string> {
  const { db } = deps;
  let post = initial;

  // A post that already started keeps the mode it started in, even if DRY_RUN changes
  // mid-flight. Otherwise a real Instagram container could end up handled by the fake client.
  const dryRun = post.status === "approved" ? deps.globalDryRun || post.dryRun : post.dryRun;
  const meta = dryRun ? deps.fakeMeta : deps.realMeta;

  const account = post.igAccountId
    ? (await db.select().from(igAccounts).where(eq(igAccounts.id, post.igAccountId)))[0]
    : undefined;

  if (!account) return fail(deps, post, "No Instagram account is linked to this post.");
  if (account.status === "needs_reauth" && !dryRun) {
    return fail(deps, post, "The Instagram account needs to be reconnected. Reconnect it on the Accounts page.");
  }
  // Only needed before the container exists; after publishing the video is deleted.
  const videoKey = post.videoR2Key;
  if (!videoKey && !post.containerId && post.status !== "processing") return fail(deps, post, "The post has no video.");

  let token: string;
  try {
    token = dryRun ? "dry-run-token" : tokenFor(account);
  } catch {
    return fail(deps, post, "Could not decrypt the stored token. Reconnect the account.");
  }

  try {
    // ---- approved -> uploading
    if (post.status === "approved") {
      if (!dryRun) {
        const limit = await meta.getPublishingLimit(account.igUserId, token);
        if (limit.used >= limit.total) {
          await deferPost(db, post.id, new Date(now.getTime() + 60 * 60_000));
          await logEvent(db, post.id, "worker", `Instagram's daily limit reached (${limit.used}/${limit.total}). Trying again in 1 hour.`);
          return "deferred: quota";
        }
      }
      post = await transition(db, {
        postId: post.id,
        from: "approved",
        to: "uploading",
        actor: "worker",
        message: dryRun ? "Started (dry run: nothing will reach Instagram)" : "Started publishing",
        patch: { dryRun },
      });
    }

    // ---- uploading -> processing (create the container exactly once)
    if (post.status === "uploading") {
      if (!post.containerId) {
        if (!videoKey) return fail(deps, post, "The post has no video.");
        const videoUrl = await deps.videos.presignGet(videoKey, VIDEO_URL_TTL_SECONDS);
        const container = await meta.createReelContainer({
          igUserId: account.igUserId,
          token,
          videoUrl,
          caption: post.caption,
          aiGenerated: post.aiGenerated,
        });
        // Save the container id before doing anything else, so a crash after this point
        // resumes with the same container instead of creating a second one.
        await db.update(posts).set({ containerId: container.id, updatedAt: new Date() }).where(eq(posts.id, post.id));
        post = { ...post, containerId: container.id };
      }
      post = await transition(db, {
        postId: post.id,
        from: "uploading",
        to: "processing",
        actor: "worker",
        message: "Video handed to Instagram; waiting for processing",
        patch: { processingStartedAt: now },
        detail: { containerId: post.containerId },
      });
    }

    // ---- processing -> published
    if (post.status === "processing" && post.containerId) {
      const status = await meta.getContainerStatus(post.containerId, token);

      switch (status.statusCode) {
        case "IN_PROGRESS": {
          const started = post.processingStartedAt ?? now;
          const age = now.getTime() - started.getTime();
          if (age > CONTAINER_MAX_AGE_MS) return fail(deps, post, "Instagram did not finish processing within 24 hours.");
          await db.update(posts).set({ nextAttemptAt: null }).where(eq(posts.id, post.id));
          return "waiting: processing";
        }
        case "ERROR":
          return fail(deps, post, `Instagram could not process the video${status.status ? ` (${status.status})` : ""}. Check format: MP4/H.264, 9:16, 3–90 s.`);
        case "EXPIRED":
          return fail(deps, post, "The Instagram upload expired (not published within 24 hours).");
        case "PUBLISHED":
          // Our publish call reached Instagram but we never saved the response (timeout or crash).
          // Never publish again. Record it honestly.
          post = await transition(db, {
            postId: post.id,
            from: "processing",
            to: "published",
            actor: "worker",
            message: "Instagram reports this already published (the earlier response was lost). Media id unknown; check the profile.",
            patch: { publishedAt: now, nextAttemptAt: null, failureReason: null },
          });
          await deleteVideo(deps, post, dryRun);
          return "published: recovered";
        case "FINISHED": {
          const media = await meta.publish(account.igUserId, post.containerId, token);
          const permalink = await meta.getPermalink(media.id, token).catch(() => null);
          post = await transition(db, {
            postId: post.id,
            from: "processing",
            to: "published",
            actor: "worker",
            message: dryRun ? "Dry run complete. Nothing was posted to Instagram." : "Published to Instagram",
            patch: {
              igMediaId: media.id,
              permalink,
              publishedAt: now,
              nextAttemptAt: null,
              failureReason: null,
              commentStatus: post.firstComment ? "pending" : "none",
            },
            detail: { mediaId: media.id },
          });
          await postFirstComment(deps, meta, post, token);
          await deleteVideo(deps, post, dryRun);
          return dryRun ? "published: dry run" : "published";
        }
      }
    }

    return "noop";
  } catch (err) {
    return handleError(deps, post, account, err, now);
  }
}

function tokenFor(account: IgAccount): string {
  return decryptToken({
    ciphertext: account.tokenCiphertext,
    iv: account.tokenIv,
    tag: account.tokenTag,
    keyVersion: account.keyVersion,
  });
}

async function postFirstComment(deps: WorkerDeps, meta: MetaClient, post: Post, token: string) {
  if (!post.firstComment || !post.igMediaId) return;
  try {
    await meta.comment(post.igMediaId, post.firstComment, token);
    await deps.db.update(posts).set({ commentStatus: "done", commentError: null }).where(eq(posts.id, post.id));
    await logEvent(deps.db, post.id, "worker", "First comment posted");
  } catch (err) {
    // A failed comment never un-publishes the reel.
    const message = (err as Error).message;
    await deps.db.update(posts).set({ commentStatus: "failed", commentError: message }).where(eq(posts.id, post.id));
    await logEvent(deps.db, post.id, "worker", "The reel is live, but the first comment failed. Post it manually.", { error: message });
  }
}

async function deleteVideo(deps: WorkerDeps, post: Post, dryRun: boolean) {
  // Dry runs keep the video so you can duplicate the post and publish it for real.
  if (dryRun || !post.videoR2Key) return;
  try {
    await deps.videos.delete(post.videoR2Key);
    await deps.db.update(posts).set({ videoR2Key: null }).where(eq(posts.id, post.id));
  } catch (err) {
    await logEvent(deps.db, post.id, "worker", "Could not delete the video from storage; delete it manually.", {
      error: (err as Error).message,
    });
  }
}

async function deferPost(db: Db, postId: string, until: Date) {
  await db.update(posts).set({ nextAttemptAt: until }).where(eq(posts.id, postId));
}

async function fail(deps: WorkerDeps, post: Post, reason: string): Promise<string> {
  if (post.status === "draft" || post.status === "published" || post.status === "failed") return `skipped: ${post.status}`;
  await transition(deps.db, {
    postId: post.id,
    from: post.status,
    to: "failed",
    actor: "worker",
    message: reason,
    patch: { failureReason: reason, nextAttemptAt: null },
  });
  return `failed: ${reason}`;
}

async function handleError(deps: WorkerDeps, post: Post, account: IgAccount, err: unknown, now: Date): Promise<string> {
  const { db } = deps;

  if (err instanceof MetaError && err.kind === "auth") {
    await db.update(igAccounts).set({ status: "needs_reauth", updatedAt: new Date() }).where(eq(igAccounts.id, account.id));
    return fail(deps, post, `Instagram rejected the token (${err.message}). Reconnect the account, then retry.`);
  }

  if (err instanceof MetaError && err.kind === "permanent") {
    return fail(deps, post, `Instagram refused the request: ${err.message}`);
  }

  // Transient: Meta error, network error, or storage hiccup. Back off and retry.
  const attempts = post.attempts + 1;
  const message = (err as Error).message;
  if (attempts >= MAX_ATTEMPTS) {
    await db.update(posts).set({ attempts }).where(eq(posts.id, post.id));
    return fail(deps, { ...post, attempts }, `Gave up after ${attempts} attempts. Last error: ${message}`);
  }
  const waitMin = BACKOFF_MINUTES[attempts - 1] ?? 20;
  const next = new Date(now.getTime() + waitMin * 60_000);
  await db.update(posts).set({ attempts, nextAttemptAt: next }).where(eq(posts.id, post.id));
  await logEvent(db, post.id, "worker", `Temporary problem (attempt ${attempts} of ${MAX_ATTEMPTS}). Retrying in ${waitMin} min.`, {
    error: message,
  });
  return `retry in ${waitMin}m`;
}
