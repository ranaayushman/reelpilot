import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/ActionButton";
import { Icon } from "@/components/Icon";
import { PostForm } from "@/components/PostForm";
import { StatusMark } from "@/components/StatusMark";
import type { Post, PostEvent } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { fmtBytes, fmtDateTime, relative, TZ } from "@/lib/format";
import { approvalProblems } from "@/lib/posts/service";
import { DELETABLE, EDITABLE, STATUS_INFO } from "@/lib/posts/state";
import { postDetail, postTitle } from "@/lib/queries";
import { MAX_VIDEO_BYTES, r2Store } from "@/lib/r2";
import { approveAction, deleteAction, duplicateAction, retryAction, unapproveAction, updatePostAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const data = await postDetail(user.id, id);
  if (!data) notFound();
  const { post, events, accounts } = data;

  let videoUrl: string | null = null;
  if (post.videoR2Key) {
    videoUrl = await r2Store.presignGet(post.videoR2Key, 60 * 60).catch(() => null);
  }

  const editable = EDITABLE.includes(post.status);
  const lockReason =
    post.status === "published"
      ? "Published posts can't be edited here. Edit the caption in the Instagram app, or duplicate this post as a new draft."
      : !editable
        ? "Publishing is in progress. Editing is locked until it finishes."
        : undefined;

  return (
    <div>
      <Link href="/posts" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <Icon name="arrowLeft" /> Schedule
      </Link>

      <header className="mb-8 flex flex-col gap-4 border-b border-line pb-6 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <h1 className="text-[28px] leading-tight font-bold tracking-tight break-words">{postTitle(post)}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <StatusMark status={post.status} dryRun={post.dryRun} />
            <span className="text-sm text-muted">{STATUS_INFO[post.status].explain}</span>
          </div>
          <Facts post={post} />
        </div>
        <Actions post={post} />
      </header>

      <PostForm
        action={updatePostAction}
        submitLabel={post.status === "approved" ? "Save changes (removes approval)" : "Save changes"}
        locked={lockReason}
        timezoneLabel={TZ === "Asia/Kolkata" ? "IST" : TZ}
        maxVideoMb={Math.round(MAX_VIDEO_BYTES / 1024 / 1024)}
        accounts={accounts.map((a) => ({
          id: a.id,
          label: `@${a.username ?? a.igUserId}${a.status === "needs_reauth" ? " (reconnect needed)" : ""}`,
        }))}
        initial={{
          postId: post.id,
          title: post.title,
          caption: post.caption,
          firstComment: post.firstComment,
          scheduledAt: post.scheduledAt?.toISOString() ?? null,
          igAccountId: post.igAccountId,
          aiGenerated: post.aiGenerated,
          videoKey: post.videoR2Key,
          videoUrl,
          videoBytes: post.videoBytes,
        }}
      />

      <History events={events} />
    </div>
  );
}

function Facts({ post }: { post: Post }) {
  const now = new Date();
  const items: string[] = [];
  if (post.status === "published" && post.publishedAt) items.push(`Published ${fmtDateTime(post.publishedAt)}`);
  else if (post.scheduledAt) items.push(`Scheduled for ${fmtDateTime(post.scheduledAt)} (${relative(post.scheduledAt, now)})`);
  else items.push("No publish time set");
  items.push(post.source === "github" ? "From GitHub inbox" : "Uploaded here");
  if (post.videoBytes) items.push(fmtBytes(post.videoBytes));
  if (post.attempts > 0 && post.status !== "published") items.push(`Attempt ${post.attempts} of 3`);
  if (post.nextAttemptAt && post.nextAttemptAt > now) items.push(`Next try ${relative(post.nextAttemptAt, now)}`);
  return (
    <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
      {items.map((i) => (
        <li key={i}>{i}</li>
      ))}
    </ul>
  );
}

function Actions({ post }: { post: Post }) {
  const fields = { postId: post.id };

  if (post.status === "draft") {
    const problems = approvalProblems(post);
    return (
      <div className="flex shrink-0 flex-col items-start gap-3 md:items-end">
        {problems.length ? (
          <div className="max-w-xs text-sm md:text-right">
            <p className="font-medium">Before you can approve:</p>
            <ul className="text-muted">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
        ) : (
          <ActionButton action={approveAction} fields={fields} label="Approve and schedule" pendingLabel="Approving" variant="primary" icon="check" />
        )}
        <ActionButton action={deleteAction} fields={fields} label="Delete draft" variant="quiet" confirm="Delete this draft and its video?" showOk={false} />
      </div>
    );
  }

  if (post.status === "approved") {
    return (
      <div className="flex shrink-0 flex-col items-start gap-2 md:items-end">
        <ActionButton action={unapproveAction} fields={fields} label="Move back to draft" pendingLabel="Moving" />
        <p className="max-w-xs text-sm text-muted md:text-right">Stops it from publishing. You can approve it again later.</p>
      </div>
    );
  }

  if (post.status === "failed") {
    return (
      <div className="flex max-w-sm shrink-0 flex-col items-start gap-3 md:items-end">
        <p className="rounded-md border border-bad/30 bg-surface p-3 text-sm text-bad">{post.failureReason ?? "Failed."}</p>
        <ActionButton action={retryAction} fields={fields} label="Send back to draft" pendingLabel="Moving" icon="refresh" />
        {DELETABLE.includes(post.status) ? (
          <ActionButton action={deleteAction} fields={fields} label="Delete" variant="quiet" confirm="Delete this post and its video?" showOk={false} />
        ) : null}
      </div>
    );
  }

  if (post.status === "published") {
    return (
      <div className="flex shrink-0 flex-col items-start gap-3 md:items-end">
        {post.permalink ? (
          <a href={post.permalink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent-ink hover:underline">
            <Icon name="link" /> View on Instagram
          </a>
        ) : null}
        {post.commentStatus === "failed" ? (
          <p className="max-w-xs text-sm text-bad md:text-right">The first comment didn't post: {post.commentError}. Add it manually.</p>
        ) : post.commentStatus === "done" ? (
          <p className="text-sm text-muted">First comment posted.</p>
        ) : null}
        <ActionButton action={duplicateAction} fields={fields} label={post.dryRun ? "Copy to a new draft to post for real" : "Duplicate as draft"} icon="copy" showOk={false} />
      </div>
    );
  }

  return null;
}

function History({ events }: { events: PostEvent[] }) {
  return (
    <section className="mt-14 max-w-2xl" aria-labelledby="history">
      <h2 id="history" className="mb-4 text-lg font-semibold">
        History
      </h2>
      {events.length === 0 ? (
        <p className="text-muted">No events yet.</p>
      ) : (
        <ol className="border-l border-line">
          {events.map((e) => (
            <li key={e.id} className="relative pb-4 pl-5">
              <span className="absolute top-2 -left-[3.5px] size-1.5 rounded-full bg-muted" aria-hidden />
              <p className="text-[15px]">{e.message}</p>
              <p className="text-xs text-muted">
                {fmtDateTime(e.createdAt)}, by {e.actor === "user" ? "you" : e.actor === "ingest" ? "GitHub inbox" : e.actor}
                {e.detail && typeof e.detail === "object" && "error" in e.detail ? ` (${String((e.detail as { error: unknown }).error)})` : ""}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
