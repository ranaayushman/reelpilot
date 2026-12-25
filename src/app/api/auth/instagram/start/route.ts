import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { randomToken } from "@/lib/crypto";
import { authorizeUrl } from "@/lib/meta/oauth";
import { appUrl } from "@/lib/url";

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.redirect(`${appUrl()}/login`);
  const state = randomToken(24);
  (await cookies()).set("ig_oauth_state", state, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/api/auth/instagram",
    maxAge: 600,
  });
  return NextResponse.redirect(authorizeUrl(state));
}
