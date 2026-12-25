import { NextResponse } from "next/server";
import { z } from "zod";
import { currentUser, userFromApiKey } from "@/lib/auth";
import { ALLOWED_VIDEO_TYPES, MAX_VIDEO_BYTES, r2Store, videoKeyFor } from "@/lib/r2";

const body = z.object({
  fileName: z.string().min(1).max(200),
  contentType: z.enum(ALLOWED_VIDEO_TYPES as [string, ...string[]]),
  size: z.number().int().positive().max(MAX_VIDEO_BYTES),
});

/** Returns a short-lived URL the browser (or GitHub Action) PUTs the video to, straight into R2. */
export async function POST(request: Request) {
  const user = (await userFromApiKey(request)) ?? (await currentUser());
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const mb = Math.round(MAX_VIDEO_BYTES / 1024 / 1024);
    return NextResponse.json({ error: `Expected an MP4 or MOV under ${mb} MB`, issues: parsed.error.issues }, { status: 400 });
  }
  const key = videoKeyFor(user.id, parsed.data.fileName);
  const { url, headers } = await r2Store.presignPut(key, parsed.data.contentType, 15 * 60);
  return NextResponse.json({ key, url, headers });
}
