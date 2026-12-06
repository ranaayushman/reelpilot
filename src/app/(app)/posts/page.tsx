import Link from "next/link";
import { ActionButton } from "@/components/ActionButton";
import { buttonClass } from "@/components/button";
import { Icon } from "@/components/Icon";
import { StatusMark } from "@/components/StatusMark";
import type { Post } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { dayLabel, fmtDateTime, fmtTime, groupByDay, relative } from "@/lib/format";
import { approvalProblems } from "@/lib/posts/service";
import { postTitle, scheduleData, tokenDaysLeft } from "@/lib/queries";
import { runWorkerAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function SchedulePage() {
  const user = await requireUser();
  const data = await scheduleData(user.id);
  const now = new Date();
  const accountName = new Map(data.accounts.map((a) => [a.id, a.username ? `@${a.username}` : a.igUserId]));
  const review = [...data.failed, ...data.drafts];

  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_300px]">
      <div className="min-w-0">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[28px] leading-tight font-bold tracking-tight">Schedule</h1>
            <p className="text-muted">{summaryLine(data.scheduled.length, review.length)}</p>
          </div>
          <Link href="/posts/new" className={buttonClass("primary")}>
            <Icon name="plus" /> New post
          </Link>
        </div>

        {data.accounts.length === 0 ? (
          <section className="mb-10 rounded-lg border border-line bg-surface p-6">
            <h2 className="text-lg font-semibold">Connect your Instagram account first</h2>
            <p className="mt-1 mb-4 max-w-prose text-muted">
              Reelpilot publishes through the official Instagram API. Connect a professional (Business or Creator) account to
              start scheduling.
            </p>
            <Link href="/accounts" className={buttonClass("primary")}>
              Connect Instagram
            </Link>
          </section>
        ) : null}

        <section aria-labelledby="review" className="mb-12">
          <h2 id="review" className="mb-3 text-lg font-semibold">
            Needs your review <span className="font-normal text-muted tnum">{review.length}</span>
          </h2>
          {review.length === 0 ? (
            <p className="text-muted">Nothing waiting. New uploads and GitHub inbox reels land here as drafts.</p>
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
              {review.map((p) => (
                <ReviewRow key={p.id} post={p} account={p.igAccountId ? accountName.get(p.igAccountId) : undefined} />
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="upcoming" className="mb-12">
          <h2 id="upcoming" className="mb-4 text-lg font-semibold">
            Going out
          </h2>
          {data.scheduled.length === 0 ? (
            <p className="text-muted">Nothing approved yet. Approve a draft to put it on the schedule.</p>
          ) : (
            <div className="flex flex-col gap-8">
              {groupByDay(data.scheduled, (p) => p.scheduledAt ?? now).map((g) => (
                <div key={g.date.toISOString()}>
                  <h3 className="mb-2 text-sm font-semibold text-muted">{dayLabel(g.date, now)}</h3>
                  <ol className="border-l-2 border-ink">
                    {g.items.map((p) => (
                      <RailRow key={p.id} post={p} now={now} account={p.igAccountId ? accountName.get(p.igAccountId) : undefined} />
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          )}
        </section>

        <section aria-labelledby="posted">
          <h2 id="posted" className="mb-3 text-lg font-semibold">
            Posted in the last 14 days
          </h2>
          {data.published.length === 0 ? (
            <p className="text-muted">No posts yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {data.published.map((p) => (
                <li key={p.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2.5">
                  <span className="w-full shrink-0 text-sm text-muted sm:w-40">{p.publishedAt ? fmtDateTime(p.publishedAt) : ""}</span>
                  <Link href={`/posts/${p.id}`} className="min-w-0 flex-1 font-medium hover:underline sm:truncate">
                    {postTitle(p)}
                  </Link>
                  <StatusMark status={p.status} dryRun={p.dryRun} />
                  {p.commentStatus === "failed" ? <span className="text-sm text-bad">Comment failed</span> : null}
                  {p.permalink ? (
                    <a href={p.permalink} target="_blank" rel="noreferrer" className="text-sm text-muted hover:text-ink">
                      View on Instagram
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <aside className="flex flex-col gap-8 lg:border-l lg:border-line lg:pl-8">
        <section>
          <h2 className="mb-3 text-sm font-semibold">Accounts</h2>
          {data.accounts.length === 0 ? (
            <p className="text-sm text-muted">None connected.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {data.accounts.map((a) => {
                const days = tokenDaysLeft(a.tokenExpiresAt);
                const problem = a.status === "needs_reauth" || days < 7;
                return (
                  <li key={a.id}>
                    <p className="font-medium">@{a.username ?? a.igUserId}</p>
                    <p className={`text-sm ${problem ? "text-bad" : "text-muted"}`}>
                      {a.status === "needs_reauth"
                        ? "Reconnect needed. Posts for this account will fail."
                        : `Access renews automatically. ${days} days left on the current token.`}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section>
          <h2 className="mb-1 text-sm font-semibold">Instagram limit</h2>
          <p className="text-sm text-muted">
            <span className="text-ink tnum">{data.postedLast24h}</span> of 50 posts used in the last 24 hours.
          </p>
        </section>

        <section>
          <h2 className="mb-1 text-sm font-semibold">Publishing worker</h2>
          <p className="mb-3 text-sm text-muted">
            Checks for due posts every 5 minutes.{" "}
            {data.lastWorkerAt ? `Last activity ${relative(new Date(data.lastWorkerAt), now)}.` : "No activity recorded yet."}
          </p>
          <ActionButton action={runWorkerAction} label="Check now" pendingLabel="Checking" icon="refresh" />
        </section>
      </aside>
    </div>
  );
}

function summaryLine(scheduled: number, review: number) {
  const parts = [];
  parts.push(scheduled === 1 ? "1 post scheduled" : `${scheduled} posts scheduled`);
  if (review) parts.push(review === 1 ? "1 needs your review" : `${review} need your review`);
  return parts.join(", ") + ".";
}

function ReviewRow({ post, account }: { post: Post; account?: string }) {
  const problems = post.status === "draft" ? approvalProblems(post) : [];
  return (
    <li>
      <Link href={`/posts/${post.id}`} className="flex flex-col gap-2 px-4 py-3 hover:bg-paper/60 sm:flex-row sm:items-center sm:gap-4">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 font-medium">
            {post.source === "github" ? <Icon name="github" className="size-3.5 text-muted" label="From GitHub inbox" /> : null}
            <span className="min-w-0 truncate">{postTitle(post)}</span>
          </p>
          <p className={`text-sm ${post.status === "failed" ? "text-bad" : "text-muted"}`}>
            {post.status === "failed"
              ? post.failureReason
              : problems.length
                ? `Before approving: ${problems.map((x) => x.replace(/\.$/, "").replace(/^./, (c) => c.toLowerCase())).join(", ")}.`
                : `Ready to approve${post.scheduledAt ? ` for ${fmtDateTime(post.scheduledAt)}` : ""}${account ? ` on ${account}` : ""}.`}
          </p>
        </div>
        <div className="flex items-center gap-4">
          <StatusMark status={post.status} />
          <span className="text-sm font-semibold text-accent-ink">Review</span>
        </div>
      </Link>
    </li>
  );
}

function RailRow({ post, now, account }: { post: Post; now: Date; account?: string }) {
  const at = post.scheduledAt ?? now;
  const overdue = post.status === "approved" && at.getTime() <= now.getTime();
  return (
    <li className="relative -ml-px">
      <Link href={`/posts/${post.id}`} className="group flex items-start gap-5 py-3 pl-5 hover:bg-surface/70">
        <span className="absolute top-[22px] -left-[5px] size-2 rounded-full bg-ink" aria-hidden />
        <span className="w-14 shrink-0 text-[22px] leading-none font-semibold sm:w-16">{fmtTime(at)}</span>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 font-medium group-hover:underline sm:line-clamp-1">{postTitle(post)}</p>
          <p className="text-sm text-muted">
            {account ? `${account}. ` : ""}
            {overdue ? "Due now. The worker picks it up on its next check." : post.status === "approved" ? `Publishes ${relative(at, now)}.` : "Publishing now."}
          </p>
          <div className="mt-1 sm:hidden">
            <StatusMark status={post.status} />
          </div>
        </div>
        <div className="hidden sm:block">
          <StatusMark status={post.status} />
        </div>
      </Link>
    </li>
  );
}
