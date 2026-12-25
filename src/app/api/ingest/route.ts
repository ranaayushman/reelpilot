import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { igAccounts, posts } from "@/db/schema";
import { userFromApiKey } from "@/lib/auth";
import { logEvent } from "@/lib/posts/service";
import { keyBelongsTo } from "@/lib/r2";
import { appUrl } from "@/lib/url";

const body = z.object({
  videoKey: z.string().min(1),
  videoBytes: z.number().int().positive().optional(),
  sourceRef: z.string().min(3).max(300),
  title: z.string().max(200).optional(),
  caption: z.string().max(2200).default(""),
  firstComment: z.string().max(2200).optional(),
  scheduledAt: z.string().datetime({ offset: true }).optional(),
  aiGenerated: z.boolean().default(true),
  igUsername: z.string().optional(),
});

/**
 * Called by the reelpilot-inbox GitHub Action.
 * ALWAYS creates a draft. There is deliberately no way to approve through this endpoint.
 * Idempotent on sourceRef: re-running the Action returns the existing post.
 */
export async function POST(request: Request) {
  const user = await userFromApiKey(request);
  if (!user) return NextResponse.json({ error: "Invalid or revoked API key" }, { status: 401 });

  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid body", issues: parsed.error.issues }, { status: 400 });
  const input = parsed.data;

  if (!keyBelongsTo(input.videoKey, user.id)) {
    return NextResponse.json({ error: "videoKey must come from /api/uploads/presign" }, { status: 400 });
  }

  const db = getDb();
  const [dupe] = await db.select().from(posts).where(eq(posts.sourceRef, input.sourceRef));
  if (dupe) {
    if (dupe.userId !== user.id) return NextResponse.json({ error: "sourceRef already used" }, { status: 409 });
    return NextResponse.json({ id: dupe.id, status: dupe.status, duplicate: true });
  }

  const accounts = await db
    .select()
    .from(igAccounts)
    .where(and(eq(igAccounts.userId, user.id), eq(igAccounts.status, "active")));
  const account = input.igUsername ? accounts.find((a) => a.username === input.igUsername) : accounts.length === 1 ? accounts[0] : undefined;

  const [post] = await db
    .insert(posts)
    .values({
      userId: user.id,
      igAccountId: account?.id ?? null,
      title: input.title ?? null,
      caption: input.caption,
      firstComment: input.firstComment ?? null,
      scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
      aiGenerated: input.aiGenerated,
      videoR2Key: input.videoKey,
      videoBytes: input.videoBytes ?? null,
      source: "github",
      sourceRef: input.sourceRef,
      status: "draft",
    })
    .returning();
  if (!post) return NextResponse.json({ error: "Insert failed" }, { status: 500 });

  await logEvent(db, post.id, "ingest", "Arrived from GitHub inbox as a draft. Review and approve to schedule.", {
    sourceRef: input.sourceRef,
  });
  return NextResponse.json({ id: post.id, status: post.status, url: `${appUrl()}/posts/${post.id}` }, { status: 201 });
}
