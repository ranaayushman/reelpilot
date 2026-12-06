import type { PostStatus } from "@/db/schema";

export type Actor = "user" | "worker" | "ingest" | "system";

/**
 * Every allowed status change, and who may make it.
 * Anything not listed here is rejected by transition().
 *
 * The important rule: only a *user* can move a post out of draft.
 * The worker and the GitHub ingest can never approve anything.
 */
const ALLOWED: Record<PostStatus, Partial<Record<PostStatus, Actor[]>>> = {
  draft: { approved: ["user"] },
  approved: {
    draft: ["user"], // unapprove, or any edit
    uploading: ["worker"],
    failed: ["worker"],
  },
  uploading: {
    processing: ["worker"],
    failed: ["worker"],
  },
  processing: {
    published: ["worker"],
    failed: ["worker"],
  },
  published: {},
  failed: { draft: ["user"] }, // retry needs a fresh approval
};

export function canTransition(from: PostStatus, to: PostStatus, actor: Actor): boolean {
  return ALLOWED[from]?.[to]?.includes(actor) ?? false;
}

/** Statuses where the content can still be changed by the user. */
export const EDITABLE: readonly PostStatus[] = ["draft", "approved", "failed"];

/** Statuses the user can delete outright (nothing is in flight with Meta). */
export const DELETABLE: readonly PostStatus[] = ["draft", "failed"];

export const IN_FLIGHT: readonly PostStatus[] = ["uploading", "processing"];

export interface StatusInfo {
  label: string;
  /** One plain sentence telling the user what is happening and what happens next. */
  explain: string;
}

export const STATUS_INFO: Record<PostStatus, StatusInfo> = {
  draft: {
    label: "Draft",
    explain: "Not scheduled. Nothing will be posted until you review and approve it.",
  },
  approved: {
    label: "Approved",
    explain: "Scheduled. The worker picks it up within 5 minutes of the scheduled time.",
  },
  uploading: {
    label: "Uploading",
    explain: "The worker is handing the video to Instagram.",
  },
  processing: {
    label: "Processing",
    explain: "Instagram is processing the video. It publishes as soon as Instagram reports it ready.",
  },
  published: {
    label: "Published",
    explain: "Live on Instagram.",
  },
  failed: {
    label: "Failed",
    explain: "Stopped before publishing. Fix the cause, then send it back to draft and approve again.",
  },
};
