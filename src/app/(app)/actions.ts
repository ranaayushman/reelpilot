"use server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import { apiKeys, igAccounts, posts } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { randomToken, sha256Hex } from "@/lib/crypto";
import {
  approvePost,
  deletePost,
  duplicateAsDraft,
  editPost,
  logEvent,
  retryPost,
  TransitionError,
  unapprovePost,
} from "@/lib/posts/service";
import { keyBelongsTo, r2Store } from "@/lib/r2";
import { runTickNow } from "@/lib/worker/run";

export type ActionState = { error?: string; ok?: string } | undefined;

function message(err: unknown): string {
  if (err instanceof TransitionError) return err.message;
  console.error(err);
  return "Something went wrong on the server. Check the Vercel logs.";
}

const postFields = z.object({
  title: z.string().max(200).optional(),
  caption: z.string().max(2200, "Caption is over Instagram's 2,200 character limit."),
  firstComment: z.string().max(2200).optional(),
  scheduledAt: z.string().optional(), // ISO string computed in the browser from local time
  igAccountId: z.string().uuid().optional().or(z.literal("")),
  aiGenerated: z.boolean(),
  videoKey: z.string().optional(),
  videoBytes: z.coerce.number().int().optional(),
});

function readPostForm(formData: FormData) {
  const get = (k: string) => {
    const v = formData.get(k);
    return typeof v === "string" ? v : undefined;
  };
  return postFields.safeParse({
    title: get("title"),
    caption: get("caption") ?? "",
    firstComment: get("firstComment"),
    scheduledAt: get("scheduledAt"),
    igAccountId: get("igAccountId"),
    aiGenerated: formData.get("aiGenerated") === "on",
    videoKey: get("videoKey"),
    videoBytes: get("videoBytes") || undefined,
  });
}

async function assertAccount(userId: string, accountId: string | undefined) {
  if (!accountId) return null;
  const [acc] = await getDb()
    .select({ id: igAccounts.id })
    .from(igAccounts)
    .where(and(eq(igAccounts.id, accountId), eq(igAccounts.userId, userId)));
  if (!acc) throw new TransitionError("That Instagram account isn't yours.");
  return acc.id;
}

export async function createPostAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = readPostForm(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form." };
  const f = parsed.data;
  if (f.videoKey && !keyBelongsTo(f.videoKey, user.id)) return { error: "Upload the video again." };

  let id: string;
  try {
    const accountId = await assertAccount(user.id, f.igAccountId || undefined);
    const db = getDb();
    const [post] = await db
      .insert(posts)
      .values({
        userId: user.id,
        igAccountId: accountId,
        title: f.title?.trim() || null,
        caption: f.caption,
        firstComment: f.firstComment?.trim() || null,
        scheduledAt: f.scheduledAt ? new Date(f.scheduledAt) : null,
        aiGenerated: f.aiGenerated,
        videoR2Key: f.videoKey || null,
        videoBytes: f.videoBytes ?? null,
        source: "upload",
      })
      .returning();
    if (!post) throw new Error("Insert failed");
    await logEvent(db, post.id, "user", "Created as a draft");
    id = post.id;
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/posts");
  redirect(`/posts/${id}`);
}

export async function updatePostAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const postId = String(formData.get("postId") ?? "");
  const parsed = readPostForm(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form." };
  const f = parsed.data;
  if (f.videoKey && !keyBelongsTo(f.videoKey, user.id)) return { error: "Upload the video again." };

  try {
    const db = getDb();
    const [before] = await db.select().from(posts).where(and(eq(posts.id, postId), eq(posts.userId, user.id)));
    const accountId = await assertAccount(user.id, f.igAccountId || undefined);
    const replacedVideo = f.videoKey && before?.videoR2Key && f.videoKey !== before.videoR2Key ? before.videoR2Key : null;

    const updated = await editPost(db, postId, user.id, {
      title: f.title?.trim() || null,
      caption: f.caption,
      firstComment: f.firstComment?.trim() || null,
      scheduledAt: f.scheduledAt ? new Date(f.scheduledAt) : null,
      aiGenerated: f.aiGenerated,
      igAccountId: accountId,
      ...(f.videoKey ? { videoR2Key: f.videoKey, videoBytes: f.videoBytes ?? null } : {}),
    });
    if (replacedVideo) await r2Store.delete(replacedVideo).catch(() => undefined);

    revalidatePath(`/posts/${postId}`);
    revalidatePath("/posts");
    return { ok: before?.status === "approved" && updated.status === "draft" ? "Saved. Approval removed: review and approve again." : "Saved." };
  } catch (err) {
    return { error: message(err) };
  }
}

function postIdFrom(formData: FormData) {
  return String(formData.get("postId") ?? "");
}

export async function approveAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await approvePost(getDb(), postIdFrom(formData), user.id);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/posts", "layout");
  return { ok: "Approved. It will publish at the scheduled time." };
}

export async function unapproveAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await unapprovePost(getDb(), postIdFrom(formData), user.id);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/posts", "layout");
  return { ok: "Moved back to draft. It won't publish." };
}

export async function retryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    await retryPost(getDb(), postIdFrom(formData), user.id);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/posts", "layout");
  return { ok: "Back in draft. Fix anything needed, then approve." };
}

export async function deleteAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    const deleted = await deletePost(getDb(), postIdFrom(formData), user.id);
    if (deleted.videoR2Key) await r2Store.delete(deleted.videoR2Key).catch(() => undefined);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/posts");
  redirect("/posts");
}

export async function duplicateAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  let id: string;
  try {
    id = (await duplicateAsDraft(getDb(), postIdFrom(formData), user.id)).id;
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/posts");
  redirect(`/posts/${id}`);
}

export async function runWorkerAction(_prev: ActionState): Promise<ActionState> {
  await requireUser();
  try {
    const res = await runTickNow();
    revalidatePath("/posts", "layout");
    if (res.claimed === 0) return { ok: "Checked. Nothing was due." };
    return { ok: `Checked ${res.claimed} post${res.claimed === 1 ? "" : "s"}: ${res.outcomes.map((o) => o.result).join("; ")}` };
  } catch (err) {
    return { error: message(err) };
  }
}

export async function createApiKeyAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const name = String(formData.get("name") ?? "").trim() || "GitHub inbox";
  const key = `rp_${randomToken(32)}`;
  await getDb()
    .insert(apiKeys)
    .values({ userId: user.id, name, prefix: key.slice(0, 10), keyHash: sha256Hex(key) });
  revalidatePath("/keys");
  // Shown exactly once. Only the hash is stored.
  return { ok: key };
}

export async function revokeApiKeyAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const id = String(formData.get("keyId") ?? "");
  await getDb()
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.id, id), eq(apiKeys.userId, user.id), isNull(apiKeys.revokedAt)));
  revalidatePath("/keys");
  return { ok: "Key revoked. Anything using it stops working now." };
}

export async function disconnectAccountAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const id = String(formData.get("accountId") ?? "");
  // Deleting the row deletes the encrypted token. Posts keep their history; their account link is cleared.
  await getDb().delete(igAccounts).where(and(eq(igAccounts.id, id), eq(igAccounts.userId, user.id)));
  revalidatePath("/accounts");
  return { ok: "Disconnected. The stored token was deleted." };
}
