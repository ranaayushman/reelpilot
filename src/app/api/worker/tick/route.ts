import { Receiver } from "@upstash/qstash";
import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { appUrl } from "@/lib/url";
import { runTickNow } from "@/lib/worker/run";

export const maxDuration = 60;

/**
 * Wakes the publishing worker. Called every 5 minutes by Supabase pg_cron (supabase/02_worker_schedule.sql)
 * with `Authorization: Bearer $CRON_SECRET`. An Upstash QStash signature is also accepted if the
 * QSTASH_* signing keys are set. The tick is idempotent, so an extra or replayed call is harmless.
 */
async function authorized(request: Request, body: string): Promise<boolean> {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization") ?? "";
  if (secret && safeEqual(header, `Bearer ${secret}`)) return true;

  const signature = request.headers.get("upstash-signature");
  const current = process.env.QSTASH_CURRENT_SIGNING_KEY;
  const next = process.env.QSTASH_NEXT_SIGNING_KEY;
  if (signature && current && next) {
    try {
      await new Receiver({ currentSigningKey: current, nextSigningKey: next }).verify({
        signature,
        body,
        url: `${appUrl()}/api/worker/tick`,
      });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export async function POST(request: Request) {
  const body = await request.text();
  if (!(await authorized(request, body))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await runTickNow();
  return NextResponse.json(result);
}
