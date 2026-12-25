import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { appUrl } from "@/lib/url";

export const dynamic = "force-dynamic";

const REQUIRED = [
  "ALLOWED_EMAILS",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "DATABASE_URL",
  "TOKEN_ENC_KEY",
  "INSTAGRAM_APP_ID",
  "INSTAGRAM_APP_SECRET",
  "CRON_SECRET",
] as const;

/** Setup check. Reports only whether things are present and reachable, never their values. */
export async function GET() {
  const missing = REQUIRED.filter((k) => !process.env[k]);
  let database = "ok";
  try {
    await getDb().execute(sql`select 1 from posts limit 1`);
  } catch (err) {
    database = /does not exist/.test((err as Error).message) ? "tables missing: run supabase/01_schema.sql" : "unreachable";
  }
  const keyOk = (() => {
    try {
      return Buffer.from(process.env.TOKEN_ENC_KEY ?? "", "base64").length === 32;
    } catch {
      return false;
    }
  })();
  return NextResponse.json({
    ok: missing.length === 0 && database === "ok" && keyOk,
    appUrl: appUrl(),
    instagramRedirectUri: `${appUrl()}/api/auth/instagram/callback`,
    dryRun: (process.env.DRY_RUN ?? "true") !== "false",
    missingEnv: missing,
    tokenKeyValid: keyOk,
    database,
  });
}
