import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { draft, memoryVideos, seed, testDb } from "./helpers";
import { approvePost } from "@/lib/posts/service";
import { runTick, type WorkerDeps } from "@/lib/worker/tick";
import { refreshTokens } from "@/lib/worker/refresh";
import { FakeMetaClient } from "@/lib/meta/fake";
import { MetaError } from "@/lib/meta/types";
import { igAccounts, posts } from "@/db/schema";
import { decryptToken } from "@/lib/crypto";

const T0 = new Date("2026-12-10T03:30:00Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

async function setup(opts: { globalDryRun?: boolean } = {}) {
  const db = await testDb();
  const { user, account } = await seed(db);
  let now = T0;
  const clock = () => now;
  const real = new FakeMetaClient(clock); // stands in for the real client
  const fake = new FakeMetaClient(clock);
  const videos = memoryVideos();
  const deps: WorkerDeps = { db, realMeta: real, fakeMeta: fake, videos, globalDryRun: opts.globalDryRun ?? false, now: clock };
  const setNow = (d: Date) => {
    now = d;
  };
  const get = async (id: string) => (await db.select().from(posts).where(eq(posts.id, id)))[0]!;
  return { db, user, account, real, fake, videos, deps, setNow, get };
}

describe("worker tick", () => {
  it("never touches drafts", async () => {
    const s = await setup();
    const p = await draft(s.db, s.user.id, s.account.id);
    const res = await runTick(s.deps);
    expect(res.claimed).toBe(0);
    expect((await s.get(p.id)).status).toBe("draft");
    expect(s.real.calls).toHaveLength(0);
  });

  it("waits until the scheduled time", async () => {
    const s = await setup();
    const p = await draft(s.db, s.user.id, s.account.id);
    await approvePost(s.db, p.id, s.user.id);
    s.setNow(at(-1));
    expect((await runTick(s.deps)).claimed).toBe(0);
  });

  it("publishes across ticks, posts the comment, deletes the video", async () => {
    const s = await setup();
    const p = await draft(s.db, s.user.id, s.account.id);
    await approvePost(s.db, p.id, s.user.id);

    s.setNow(at(0));
    await runTick(s.deps);
    let row = await s.get(p.id);
    expect(row.status).toBe("processing");
    expect(row.containerId).toBeTruthy();
    const container = row.containerId;

    // Still IN_PROGRESS within the first minute
    await runTick(s.deps);
    expect((await s.get(p.id)).status).toBe("processing");

    s.setNow(at(5));
    await runTick(s.deps);
    row = await s.get(p.id);
    expect(row.status).toBe("published");
    expect(row.igMediaId).toBeTruthy();
    expect(row.containerId).toBe(container);
    expect(row.commentStatus).toBe("done");
    expect(row.videoR2Key).toBeNull();
    expect(s.videos.deleted).toHaveLength(1);
    expect(s.real.calls.filter((c) => c.method === "createReelContainer")).toHaveLength(1);
    expect(s.real.calls.filter((c) => c.method === "publish")).toHaveLength(1);

    // The real token reached the client; the AI flag was passed through
    const create = s.real.calls.find((c) => c.method === "createReelContainer")!.args[0] as { aiGenerated: boolean };
    expect(create.aiGenerated).toBe(true);
  });

  it("does not publish twice when the publish response is lost", async () => {
    const s = await setup();
    const p = await draft(s.db, s.user.id, s.account.id);
    await approvePost(s.db, p.id, s.user.id);
    s.setNow(at(0));
    await runTick(s.deps);
    const containerId = (await s.get(p.id)).containerId!;

    // Publish reaches Instagram, but our side sees a network error
    s.setNow(at(5));
    s.real.markPublished(containerId);
    s.real.statusOverride.set(containerId, "FINISHED");
    s.real.failNext.publish = new MetaError("socket hang up", "transient");
    const r1 = await runTick(s.deps);
    expect(r1.outcomes[0]!.result).toMatch(/retry/);
    s.real.statusOverride.delete(containerId);

    // Next tick: Instagram says PUBLISHED, so we record it instead of publishing again
    s.setNow(at(11));
    await runTick(s.deps);
    const row = await s.get(p.id);
    expect(row.status).toBe("published");
    expect(s.real.calls.filter((c) => c.method === "publish")).toHaveLength(1);
  });

  it("a crash between creating the container and saving state does not create a second container", async () => {
    const s = await setup();
    const p = await draft(s.db, s.user.id, s.account.id);
    await approvePost(s.db, p.id, s.user.id);
    s.setNow(at(0));
    // Simulate: uploading with a saved container id (crashed before moving to processing)
    await s.db.update(posts).set({ status: "uploading", containerId: `dry_container_${T0.getTime()}_abcd` }).where(eq(posts.id, p.id));
    await runTick(s.deps);
    expect(s.real.calls.filter((c) => c.method === "createReelContainer")).toHaveLength(0);
    expect((await s.get(p.id)).status).toBe("processing");
  });

  it("backs off on transient errors and gives up after 3 attempts", async () => {
    const s = await setup();
    const p = await draft(s.db, s.user.id, s.account.id);
    await approvePost(s.db, p.id, s.user.id);

    s.setNow(at(0));
    s.real.failNext.createReelContainer = new MetaError("server error", "transient", 2, undefined, 500);
    await runTick(s.deps);
    let row = await s.get(p.id);
    expect(row.status).toBe("uploading");
    expect(row.attempts).toBe(1);
    expect(row.nextAttemptAt?.toISOString()).toBe(at(5).toISOString());

    // Not picked up during backoff
    s.setNow(at(3));
    expect((await runTick(s.deps)).claimed).toBe(0);

    s.setNow(at(5));
    s.real.failNext.createReelContainer = new MetaError("server error", "transient");
    await runTick(s.deps);
    s.setNow(at(16));
    s.real.failNext.createReelContainer = new MetaError("server error", "transient");
    await runTick(s.deps);
    row = await s.get(p.id);
    expect(row.status).toBe("failed");
    expect(row.failureReason).toMatch(/Gave up after 3 attempts/);
  });

  it("marks the account for reconnection on an auth error", async () => {
    const s = await setup();
    const p = await draft(s.db, s.user.id, s.account.id);
    await approvePost(s.db, p.id, s.user.id);
    s.setNow(at(0));
    s.real.failNext.getPublishingLimit = new MetaError("Error validating access token", "auth", 190);
    await runTick(s.deps);
    expect((await s.get(p.id)).status).toBe("failed");
    const [acc] = await s.db.select().from(igAccounts).where(eq(igAccounts.id, s.account.id));
    expect(acc!.status).toBe("needs_reauth");
  });

  it("a failed comment does not un-publish the reel", async () => {
    const s = await setup();
    const p = await draft(s.db, s.user.id, s.account.id);
    await approvePost(s.db, p.id, s.user.id);
    s.setNow(at(0));
    await runTick(s.deps);
    s.setNow(at(5));
    s.real.failNext.comment = new MetaError("comment blocked", "permanent");
    await runTick(s.deps);
    const row = await s.get(p.id);
    expect(row.status).toBe("published");
    expect(row.commentStatus).toBe("failed");
  });

  it("dry run goes through every step without the real client and keeps the video", async () => {
    const s = await setup({ globalDryRun: true });
    const p = await draft(s.db, s.user.id, s.account.id);
    await approvePost(s.db, p.id, s.user.id);
    s.setNow(at(0));
    await runTick(s.deps);
    s.setNow(at(5));
    await runTick(s.deps);
    const row = await s.get(p.id);
    expect(row.status).toBe("published");
    expect(row.dryRun).toBe(true);
    expect(row.videoR2Key).not.toBeNull();
    expect(s.real.calls).toHaveLength(0);
    expect(s.fake.calls.length).toBeGreaterThan(0);
  });

  it("a post that started for real stays real if DRY_RUN is switched on mid-flight", async () => {
    const s = await setup();
    const p = await draft(s.db, s.user.id, s.account.id);
    await approvePost(s.db, p.id, s.user.id);
    s.setNow(at(0));
    await runTick(s.deps);
    s.deps.globalDryRun = true;
    s.setNow(at(5));
    await runTick(s.deps);
    expect((await s.get(p.id)).dryRun).toBe(false);
    expect(s.fake.calls).toHaveLength(0);
  });

  it("two concurrent ticks don't process the same post", async () => {
    const s = await setup();
    const p = await draft(s.db, s.user.id, s.account.id);
    await approvePost(s.db, p.id, s.user.id);
    s.setNow(at(0));
    const [a, b] = await Promise.all([runTick(s.deps), runTick(s.deps)]);
    expect(a.claimed + b.claimed).toBe(1);
    expect(s.real.calls.filter((c) => c.method === "createReelContainer")).toHaveLength(1);
    expect((await s.get(p.id)).status).toBe("processing");
  });
});

describe("token refresh", () => {
  it("refreshes tokens expiring soon and stores them encrypted", async () => {
    const s = await setup();
    await s.db
      .update(igAccounts)
      .set({ tokenExpiresAt: new Date(Date.now() + 10 * 86400_000) })
      .where(eq(igAccounts.id, s.account.id));
    const meta = new FakeMetaClient();
    const results = await refreshTokens(s.db, meta);
    expect(results[0]!.result).toBe("refreshed");
    const [acc] = await s.db.select().from(igAccounts).where(eq(igAccounts.id, s.account.id));
    const plain = decryptToken({ ciphertext: acc!.tokenCiphertext, iv: acc!.tokenIv, tag: acc!.tokenTag, keyVersion: acc!.keyVersion });
    expect(plain).toMatch(/^dry_token_/);
    expect(acc!.tokenExpiresAt.getTime()).toBeGreaterThan(Date.now() + 50 * 86400_000);
  });

  it("skips tokens with plenty of time left", async () => {
    const s = await setup();
    expect(await refreshTokens(s.db, new FakeMetaClient())).toHaveLength(0);
  });
});

