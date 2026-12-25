import { classifyGraphError } from "./real";
import { appUrl } from "@/lib/url";

/**
 * Business Login for Instagram. Checked against developers.facebook.com, Dec 2026.
 *   authorize:   https://www.instagram.com/oauth/authorize
 *   short token: POST https://api.instagram.com/oauth/access_token
 *   long token:  GET  https://graph.instagram.com/access_token?grant_type=ig_exchange_token
 */
export const SCOPES = [
  "instagram_business_basic",
  "instagram_business_content_publish",
  "instagram_business_manage_comments",
];

export function redirectUri(): string {
  return `${appUrl()}/api/auth/instagram/callback`;
}

export function authorizeUrl(state: string): string {
  const url = new URL("https://www.instagram.com/oauth/authorize");
  url.searchParams.set("client_id", process.env.INSTAGRAM_APP_ID!);
  url.searchParams.set("redirect_uri", redirectUri());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", SCOPES.join(","));
  url.searchParams.set("state", state);
  // Ask for the professional account's login even if a personal account is signed in.
  url.searchParams.set("force_reauth", "true");
  return url.toString();
}

export interface ConnectedAccount {
  accessToken: string;
  expiresIn: number;
  igUserId: string;
  username: string | null;
  permissions: string | null;
}

export async function exchangeCode(rawCode: string): Promise<ConnectedAccount> {
  // Instagram appends "#_" to the redirect; it isn't part of the code.
  const code = rawCode.replace(/#_$/, "");

  const shortRes = await fetch("https://api.instagram.com/oauth/access_token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: process.env.INSTAGRAM_APP_ID!,
      client_secret: process.env.INSTAGRAM_APP_SECRET!,
      grant_type: "authorization_code",
      redirect_uri: redirectUri(),
      code,
    }),
    cache: "no-store",
  });
  const shortBody = (await shortRes.json().catch(() => ({}))) as {
    data?: { access_token: string; user_id: string | number; permissions?: string }[];
    access_token?: string;
    user_id?: string | number;
    permissions?: string | string[];
    error_message?: string;
  };
  // The docs show a `data` array; older responses were flat. Accept both.
  const short = shortBody.data?.[0] ?? shortBody;
  if (!shortRes.ok || !short.access_token) {
    throw new Error(shortBody.error_message ?? `Code exchange failed (HTTP ${shortRes.status})`);
  }

  const longUrl = new URL("https://graph.instagram.com/access_token");
  longUrl.searchParams.set("grant_type", "ig_exchange_token");
  longUrl.searchParams.set("client_secret", process.env.INSTAGRAM_APP_SECRET!);
  longUrl.searchParams.set("access_token", short.access_token);
  const longRes = await fetch(longUrl, { cache: "no-store" });
  const longBody = (await longRes.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!longRes.ok || !longBody.access_token) throw classifyGraphError(longRes.status, longBody as never);

  // /me gives the professional account id used for publishing, plus the username.
  const version = process.env.META_API_VERSION || "v25.0";
  const meUrl = new URL(`https://graph.instagram.com/${version}/me`);
  meUrl.searchParams.set("fields", "user_id,username");
  const meRes = await fetch(meUrl, { headers: { Authorization: `Bearer ${longBody.access_token}` }, cache: "no-store" });
  const me = (await meRes.json().catch(() => ({}))) as { user_id?: string; id?: string; username?: string };
  if (!meRes.ok) throw classifyGraphError(meRes.status, me as never);

  const perms = Array.isArray(short.permissions) ? short.permissions.join(",") : (short.permissions ?? null);
  return {
    accessToken: longBody.access_token,
    expiresIn: longBody.expires_in ?? 5_184_000,
    igUserId: String(me.user_id ?? short.user_id ?? me.id),
    username: me.username ?? null,
    permissions: perms,
  };
}
