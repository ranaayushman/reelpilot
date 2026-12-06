import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { draft, seed, testDb } from "./helpers";
import { canTransition } from "@/lib/posts/state";
import { approvePost, editPost, retryPost, transition, TransitionError, unapprovePost, deletePost } from "@/lib/posts/service";
import { postEvents, posts } from "@/db/schema";

describe("state machine rules", () => {
  it("only a user can approve", () => {
    expect(canTransition("draft", "approved", "user")).toBe(true);
    expect(canTransition("draft", "approved", "worker")).toBe(false);
    expect(canTransition("draft", "approved", "ingest")).toBe(false);
  });

  it("the worker cannot skip states or leave published", () => {
    expect(canTransition("draft", "uploading", "worker")).toBe(false);
    expect(canTransition("approved", "published", "worker")).toBe(false);
    expect(canTransition("published", "draft", "user")).toBe(false);
  });
});

describe("post service", () => {
  it("approves a complete draft and logs it", async () => {
    const db = await testDb();
    const { user, account } = await seed(db);
    const p = await draft(db, user.id, account.id);
    const approved = await approvePost(db, p.id, user.id);
    expect(approved.status).toBe("approved");
    expect(approved.approvedBy).toBe(user.id);
    const events = await db.select().from(postEvents).where(eq(postEvents.postId, p.id));
    expect(events.map((e) => e.toStatus)).toEqual(["approved"]);
  });

  it("refuses to approve an incomplete draft and says why", async () => {
    const db = await testDb();
    const { user, account } = await seed(db);
    const p = await draft(db, user.id, account.id, { videoR2Key: null, scheduledAt: null });
    await expect(approvePost(db, p.id, user.id)).rejects.toThrow(/Add a video\. Set a publish time\./);
  });

  it("database rejects an approved post with no approval recorded", async () => {
    const db = await testDb();
    const { user, account } = await seed(db);
    const p = await draft(db, user.id, account.id);
    await expect(db.update(posts).set({ status: "approved" }).where(eq(posts.id, p.id))).rejects.toThrow();
    await expect(
      db.execute(sql`update posts set status = 'published' where id = ${p.id}`),
    ).rejects.toThrow();
  });

  it("editing an approved post removes the approval", async () => {
    const db = await testDb();
    const { user, account } = await seed(db);
    const p = await draft(db, user.id, account.id);
    await approvePost(db, p.id, user.id);
    const edited = await editPost(db, p.id, user.id, { caption: "new caption" });
    expect(edited.status).toBe("draft");
    expect(edited.approvedAt).toBeNull();
    expect(edited.caption).toBe("new caption");
  });

  it("another user's post can't be touched", async () => {
    const db = await testDb();
    const { user, account } = await seed(db);
    const p = await draft(db, user.id, account.id);
    const otherId = "00000000-0000-0000-0000-000000000000";
    await expect(approvePost(db, p.id, otherId)).rejects.toThrow(TransitionError);
    await expect(deletePost(db, p.id, otherId)).rejects.toThrow(TransitionError);
  });

  it("only one of two racing transitions wins", async () => {
    const db = await testDb();
    const { user, account } = await seed(db);
    const p = await draft(db, user.id, account.id);
    await approvePost(db, p.id, user.id);
    const results = await Promise.allSettled([
      unapprovePost(db, p.id, user.id),
      transition(db, { postId: p.id, from: "approved", to: "uploading", actor: "worker", message: "x" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("retry from failed requires a fresh approval", async () => {
    const db = await testDb();
    const { user, account } = await seed(db);
    const p = await draft(db, user.id, account.id);
    await approvePost(db, p.id, user.id);
    await transition(db, { postId: p.id, from: "approved", to: "failed", actor: "worker", message: "boom", patch: { containerId: "c1" } });
    const back = await retryPost(db, p.id, user.id);
    expect(back.status).toBe("draft");
    expect(back.approvedAt).toBeNull();
    expect(back.containerId).toBeNull();
  });
});
