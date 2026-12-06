import { and, eq, lte } from "drizzle-orm";
import type { Db } from "@/db";
import { igAccounts } from "@/db/schema";
import { decryptToken, encryptToken } from "@/lib/crypto";
import { MetaError, type MetaClient } from "@/lib/meta/types";

/** Refresh when a token expires within this window (Meta tokens last ~60 days). */
export const REFRESH_WINDOW_DAYS = 20;
const DAY = 24 * 60 * 60 * 1000;

export interface RefreshResult {
  accountId: string;
  username: string | null;
  result: "refreshed" | "expired" | "needs_reauth" | "error";
  detail?: string;
}

/**
 * Daily job. Meta only allows refreshing a long-lived token that is at least 24 h old
 * and not yet expired; an expired token can't be refreshed and the user must reconnect.
 */
export async function refreshTokens(db: Db, meta: MetaClient, now = new Date()): Promise<RefreshResult[]> {
  const candidates = await db
    .select()
    .from(igAccounts)
    .where(
      and(
        eq(igAccounts.status, "active"),
        lte(igAccounts.tokenExpiresAt, new Date(now.getTime() + REFRESH_WINDOW_DAYS * DAY)),
        lte(igAccounts.tokenRefreshedAt, new Date(now.getTime() - DAY)),
      ),
    );

  const results: RefreshResult[] = [];
  for (const acc of candidates) {
    if (acc.tokenExpiresAt <= now) {
      await db.update(igAccounts).set({ status: "needs_reauth", updatedAt: now }).where(eq(igAccounts.id, acc.id));
      results.push({ accountId: acc.id, username: acc.username, result: "expired" });
      continue;
    }
    try {
      const current = decryptToken({
        ciphertext: acc.tokenCiphertext,
        iv: acc.tokenIv,
        tag: acc.tokenTag,
        keyVersion: acc.keyVersion,
      });
      const fresh = await meta.refreshToken(current);
      const enc = encryptToken(fresh.accessToken);
      await db
        .update(igAccounts)
        .set({
          tokenCiphertext: enc.ciphertext,
          tokenIv: enc.iv,
          tokenTag: enc.tag,
          keyVersion: enc.keyVersion,
          tokenExpiresAt: new Date(now.getTime() + fresh.expiresIn * 1000),
          tokenRefreshedAt: now,
          updatedAt: now,
        })
        .where(eq(igAccounts.id, acc.id));
      results.push({ accountId: acc.id, username: acc.username, result: "refreshed" });
    } catch (err) {
      if (err instanceof MetaError && err.kind === "auth") {
        await db.update(igAccounts).set({ status: "needs_reauth", updatedAt: now }).where(eq(igAccounts.id, acc.id));
        results.push({ accountId: acc.id, username: acc.username, result: "needs_reauth", detail: err.message });
      } else {
        // Leave it; tomorrow's run tries again. 20 days of runway covers many failures.
        results.push({ accountId: acc.id, username: acc.username, result: "error", detail: (err as Error).message });
      }
    }
  }
  return results;
}
