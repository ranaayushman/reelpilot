import Link from "next/link";
import { eq } from "drizzle-orm";
import { Icon } from "@/components/Icon";
import { PostForm } from "@/components/PostForm";
import { getDb } from "@/db";
import { igAccounts } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { TZ } from "@/lib/format";
import { MAX_VIDEO_BYTES } from "@/lib/r2";
import { createPostAction } from "../../actions";

export default async function NewPostPage() {
  const user = await requireUser();
  const accounts = await getDb().select().from(igAccounts).where(eq(igAccounts.userId, user.id));

  return (
    <div>
      <Link href="/posts" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <Icon name="arrowLeft" /> Schedule
      </Link>
      <h1 className="text-[28px] leading-tight font-bold tracking-tight">New post</h1>
      <p className="mb-8 text-muted">It's saved as a draft. You approve it on the next screen.</p>
      <PostForm
        action={createPostAction}
        submitLabel="Save draft"
        timezoneLabel={TZ === "Asia/Kolkata" ? "IST" : TZ}
        maxVideoMb={Math.round(MAX_VIDEO_BYTES / 1024 / 1024)}
        accounts={accounts.map((a) => ({
          id: a.id,
          label: `@${a.username ?? a.igUserId}${a.status === "needs_reauth" ? " (reconnect needed)" : ""}`,
        }))}
      />
    </div>
  );
}
