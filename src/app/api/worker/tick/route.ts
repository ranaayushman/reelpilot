import { Receiver } from "@upstash/qstash";
import { NextResponse } from "next/server";
import { runTickNow } from "@/lib/worker/run";

export const maxDuration = 60;

/**
 * Called by an Upstash QStash schedule every 5 minutes.
 * The signature check means only QStash can trigger it. A replayed signature (valid for
 * 5 minutes) is harmless: the tick is idempotent and claims posts with row locks.
 */
export async function POST(request: Request) {
  const signature = request.headers.get("upstash-signature");
  if (!signature) return NextResponse.json({ error: "Missing signature" }, { status: 401 });

  const body = await request.text();
  const receiver = new Receiver({
    currentSigningKey: process.env.QSTASH_CURRENT_SIGNING_KEY!,
    nextSigningKey: process.env.QSTASH_NEXT_SIGNING_KEY!,
  });
  try {
    // Build the URL from APP_URL, not request.url, which can differ behind Vercel's proxy.
    await receiver.verify({ signature, body, url: `${process.env.APP_URL}/api/worker/tick` });
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  const result = await runTickNow();
  return NextResponse.json(result);
}
