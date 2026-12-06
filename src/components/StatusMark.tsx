import type { PostStatus } from "@/db/schema";
import { STATUS_INFO } from "@/lib/posts/state";
import { Icon } from "./Icon";

const tone: Record<PostStatus, string> = {
  draft: "text-muted",
  approved: "text-ink",
  uploading: "text-wait",
  processing: "text-wait",
  published: "text-ok",
  failed: "text-bad",
};

const icon: Record<PostStatus, Parameters<typeof Icon>[0]["name"]> = {
  draft: "pencil",
  approved: "clock",
  uploading: "spinner",
  processing: "spinner",
  published: "check",
  failed: "alert",
};

/** Plain text plus a glyph. A status is information, so it reads as a word, not a coloured pill. */
export function StatusMark({ status, dryRun }: { status: PostStatus; dryRun?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm font-medium ${tone[status]}`}>
      <Icon name={icon[status]} className="size-3.5" />
      {STATUS_INFO[status].label}
      {dryRun && status === "published" ? <span className="font-normal text-muted">(dry run)</span> : null}
    </span>
  );
}
