import { desc, eq } from "drizzle-orm";
import { ActionButton } from "@/components/ActionButton";
import { NewKeyForm } from "@/components/NewKeyForm";
import { getDb } from "@/db";
import { apiKeys } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { fmtDateTime, relative } from "@/lib/format";
import { createApiKeyAction, revokeApiKeyAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function KeysPage() {
  const user = await requireUser();
  const keys = await getDb().select().from(apiKeys).where(eq(apiKeys.userId, user.id)).orderBy(desc(apiKeys.createdAt));
  const now = new Date();

  return (
    <div className="max-w-3xl">
      <h1 className="text-[28px] leading-tight font-bold tracking-tight">API keys</h1>
      <p className="mb-8 max-w-prose text-muted">
        Keys let your GitHub inbox send reels here. A key can only upload videos and create drafts. It can't approve or publish
        anything.
      </p>

      <section className="mb-10">
        <NewKeyForm action={createApiKeyAction} />
      </section>

      <section aria-labelledby="existing">
        <h2 id="existing" className="mb-3 text-lg font-semibold">
          Your keys
        </h2>
        {keys.length === 0 ? (
          <p className="text-muted">No keys yet.</p>
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
            {keys.map((k) => (
              <li key={k.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 p-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{k.name}</p>
                  <p className="text-sm text-muted">
                    <code>{k.prefix}…</code>, created {fmtDateTime(k.createdAt)}.{" "}
                    {k.revokedAt ? `Revoked ${relative(k.revokedAt, now)}.` : k.lastUsedAt ? `Last used ${relative(k.lastUsedAt, now)}.` : "Never used."}
                  </p>
                </div>
                {k.revokedAt ? (
                  <span className="text-sm text-muted">Revoked</span>
                ) : (
                  <ActionButton action={revokeApiKeyAction} fields={{ keyId: k.id }} label="Revoke" variant="danger" confirm="Revoke this key? Anything using it stops working immediately." />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
