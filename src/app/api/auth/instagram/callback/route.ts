import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { igAccounts } from "@/db/schema";
import { currentUser } from "@/lib/auth";
import { encryptToken, safeEqual } from "@/lib/crypto";
import { exchangeCode } from "@/lib/meta/oauth";
import { appUrl } from "@/lib/url";

function back(query: string) {
  return NextResponse.redirect(`${appUrl()}/accounts?${query}`);
}

export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.redirect(`${appUrl()}/login`);

  const url = new URL(request.url);
  const jar = await cookies();
  const expected = jar.get("ig_oauth_state")?.value;
  jar.delete({ name: "ig_oauth_state", path: "/api/auth/instagram" });

  if (url.searchParams.get("error")) return back("error=denied");
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code");
  if (!expected || !safeEqual(state, expected) || !code) return back("error=state");

  try {
    const acc = await exchangeCode(code);
    const enc = encryptToken(acc.accessToken);
    const now = new Date();
    const db = getDb();

    const [existing] = await db.select().from(igAccounts).where(eq(igAccounts.igUserId, acc.igUserId));
    if (existing && existing.userId !== user.id) return back("error=owned");

    const values = {
      userId: user.id,
      igUserId: acc.igUserId,
      username: acc.username,
      tokenCiphertext: enc.ciphertext,
      tokenIv: enc.iv,
      tokenTag: enc.tag,
      keyVersion: enc.keyVersion,
      tokenExpiresAt: new Date(now.getTime() + acc.expiresIn * 1000),
      tokenRefreshedAt: now,
      scopes: acc.permissions,
      status: "active" as const,
      updatedAt: now,
    };
    await db.insert(igAccounts).values(values).onConflictDoUpdate({ target: igAccounts.igUserId, set: values });
    return back(`connected=${encodeURIComponent(acc.username ?? acc.igUserId)}`);
  } catch (err) {
    // Never log the code or tokens; the message alone is enough to debug.
    console.error("Instagram connect failed:", (err as Error).message);
    return back(`error=exchange&detail=${encodeURIComponent((err as Error).message.slice(0, 160))}`);
  }
}
