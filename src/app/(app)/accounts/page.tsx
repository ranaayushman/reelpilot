import { eq } from "drizzle-orm";
import { ActionButton } from "@/components/ActionButton";
import { buttonClass } from "@/components/button";
import { Icon } from "@/components/Icon";
import { getDb } from "@/db";
import { igAccounts } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { fmtDateTime, relative } from "@/lib/format";
import { SCOPES } from "@/lib/meta/oauth";
import { tokenDaysLeft } from "@/lib/queries";
import { disconnectAccountAction } from "../actions";

export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  denied: "You cancelled the Instagram login. Nothing was connected.",
  state: "The login session expired or didn't match. Try connecting again.",
  owned: "That Instagram account is already connected to another Reelpilot user.",
  exchange: "Instagram didn't accept the login.",
};

export default async function AccountsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const q = await searchParams;
  const accounts = await getDb().select().from(igAccounts).where(eq(igAccounts.userId, user.id));
  const now = new Date();

  return (
    <div className="max-w-3xl">
      <h1 className="text-[28px] leading-tight font-bold tracking-tight">Accounts</h1>
      <p className="mb-8 text-muted">Instagram accounts Reelpilot can publish to. Each account's access is encrypted and only used for your posts.</p>

      {q.connected ? (
        <p role="status" className="mb-6 flex items-center gap-2 rounded-md border border-ok/30 bg-surface p-3 text-sm text-ok">
          <Icon name="check" /> Connected @{q.connected}.
        </p>
      ) : null}
      {q.error ? (
        <p role="alert" className="mb-6 rounded-md border border-bad/30 bg-surface p-3 text-sm text-bad">
          {ERRORS[q.error] ?? "Connecting failed."} {q.detail ? <span className="text-muted">({q.detail})</span> : null}
        </p>
      ) : null}

      {accounts.length > 0 ? (
        <ul className="mb-10 divide-y divide-line rounded-lg border border-line bg-surface">
          {accounts.map((a) => {
            const days = tokenDaysLeft(a.tokenExpiresAt);
            const granted = new Set((a.scopes ?? "").split(",").map((s) => s.trim()));
            const missing = a.scopes ? SCOPES.filter((s) => !granted.has(s)) : [];
            return (
              <li key={a.id} className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="text-lg font-semibold">@{a.username ?? "unknown"}</p>
                  <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                    <dt className="text-muted">Status</dt>
                    <dd className={a.status === "needs_reauth" ? "text-bad" : ""}>
                      {a.status === "needs_reauth" ? "Instagram rejected the saved access. Reconnect to keep publishing." : "Connected"}
                    </dd>
                    <dt className="text-muted">Access expires</dt>
                    <dd className={days < 7 ? "text-bad" : ""}>
                      {fmtDateTime(a.tokenExpiresAt)} ({days} days). Renewed automatically once a day when under 20 days.
                    </dd>
                    <dt className="text-muted">Last renewed</dt>
                    <dd>{relative(a.tokenRefreshedAt, now)}</dd>
                    <dt className="text-muted">Account ID</dt>
                    <dd className="tnum">{a.igUserId}</dd>
                    {missing.length ? (
                      <>
                        <dt className="text-muted">Missing</dt>
                        <dd className="text-bad">{missing.join(", ")}. Reconnect and allow all permissions.</dd>
                      </>
                    ) : null}
                  </dl>
                </div>
                <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                  <a href="/api/auth/instagram/start" className={buttonClass(a.status === "needs_reauth" ? "primary" : "secondary")}>
                    <Icon name="refresh" /> Reconnect
                  </a>
                  <ActionButton
                    action={disconnectAccountAction}
                    fields={{ accountId: a.id }}
                    label="Disconnect"
                    variant="quiet"
                    confirm="Disconnect this account? Its saved access is deleted and scheduled posts for it will fail."
                  />
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      <section className="rounded-lg border border-line bg-surface p-5">
        <h2 className="text-lg font-semibold">{accounts.length ? "Connect another account" : "Connect Instagram"}</h2>
        <p className="mt-1 mb-4 text-sm text-muted">You'll sign in on Instagram and choose what Reelpilot may do. Before you start, check that:</p>
        <ol className="mb-5 list-decimal pl-5 text-sm leading-7">
          <li>The account is a professional account (Business or Creator).</li>
          <li>While the Meta app is in development, the account is added as an Instagram tester and has accepted the invite.</li>
          <li>You allow publishing and comment permissions on the Instagram screen.</li>
        </ol>
        <a href="/api/auth/instagram/start" className={buttonClass("primary")}>
          Connect with Instagram
        </a>
      </section>
    </div>
  );
}
