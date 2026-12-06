import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const postStatus = pgEnum("post_status", [
  "draft",
  "approved",
  "uploading",
  "processing",
  "published",
  "failed",
]);

export const postSource = pgEnum("post_source", ["upload", "github"]);
export const commentStatus = pgEnum("comment_status", ["none", "pending", "done", "failed"]);
export const accountStatus = pgEnum("account_status", ["active", "needs_reauth"]);
export const eventActor = pgEnum("event_actor", ["user", "worker", "ingest", "system"]);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  // Supabase auth user id (auth.users.id). Nullable so tests and scripts can create users without Supabase.
  authId: uuid("auth_id").unique(),
  email: text("email").notNull().unique(),
  ...timestamps,
});

export const igAccounts = pgTable(
  "ig_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    igUserId: text("ig_user_id").notNull(),
    username: text("username"),
    // AES-256-GCM. The token is never stored or logged in plaintext.
    tokenCiphertext: text("token_ciphertext").notNull(),
    tokenIv: text("token_iv").notNull(),
    tokenTag: text("token_tag").notNull(),
    keyVersion: integer("key_version").notNull().default(1),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }).notNull(),
    tokenRefreshedAt: timestamp("token_refreshed_at", { withTimezone: true }).notNull(),
    scopes: text("scopes"),
    status: accountStatus("status").notNull().default("active"),
    ...timestamps,
  },
  (t) => [uniqueIndex("ig_accounts_ig_user_id_uq").on(t.igUserId)],
);

export const posts = pgTable(
  "posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    igAccountId: uuid("ig_account_id").references(() => igAccounts.id, { onDelete: "set null" }),
    status: postStatus("status").notNull().default("draft"),
    title: text("title"),
    caption: text("caption").notNull().default(""),
    firstComment: text("first_comment"),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    aiGenerated: boolean("ai_generated").notNull().default(true),
    videoR2Key: text("video_r2_key"),
    videoBytes: integer("video_bytes"),
    source: postSource("source").notNull().default("upload"),
    sourceRef: text("source_ref"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedBy: uuid("approved_by").references(() => users.id),
    containerId: text("container_id"),
    processingStartedAt: timestamp("processing_started_at", { withTimezone: true }),
    igMediaId: text("ig_media_id"),
    permalink: text("permalink"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    failureReason: text("failure_reason"),
    commentStatus: commentStatus("comment_status").notNull().default("none"),
    commentError: text("comment_error"),
    dryRun: boolean("dry_run").notNull().default(false),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("posts_source_ref_uq").on(t.sourceRef),
    index("posts_due_idx").on(t.status, t.scheduledAt),
    index("posts_user_idx").on(t.userId, t.status),
    // Hard rule: nothing past draft without a recorded human approval.
    check(
      "posts_approval_required",
      sql`${t.status} not in ('approved','uploading','processing','published') or (${t.approvedAt} is not null and ${t.approvedBy} is not null)`,
    ),
  ],
);

export const postEvents = pgTable(
  "post_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    fromStatus: postStatus("from_status"),
    toStatus: postStatus("to_status"),
    actor: eventActor("actor").notNull(),
    message: text("message").notNull(),
    detail: jsonb("detail"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("post_events_post_idx").on(t.postId, t.createdAt)],
);

export const apiKeys = pgTable("api_keys", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  prefix: text("prefix").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;
export type IgAccount = typeof igAccounts.$inferSelect;
export type Post = typeof posts.$inferSelect;
export type PostEvent = typeof postEvents.$inferSelect;
export type PostStatus = (typeof postStatus.enumValues)[number];
export type ApiKey = typeof apiKeys.$inferSelect;
