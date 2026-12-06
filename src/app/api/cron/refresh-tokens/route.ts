import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { safeEqual } from "@/lib/crypto";
import { realMeta } from "@/lib/meta";
import { refreshTokens } from "@/lib/worker/refresh";

/** Vercel Cron, once a day. Vercel sends `Authorization: Bearer $CRON_SECRET`. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(header, `Bearer ${secret}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const results = await refreshTokens(getDb(), realMeta());
  return NextResponse.json({ results: results.map(({ detail: _d, ...r }) => r) });
}
