import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { randomToken, sha256url } from "@/lib/crypto";
import { appUrl } from "@/lib/env";
import { connectors } from "@/lib/platforms";
import { PLATFORMS, type Platform } from "@/lib/schema";
import { cookieOptions, readSession } from "@/lib/session";

/** Sends the user to the platform's own login. POST only, so other sites cannot trigger it. */
export async function POST(req: Request, ctx: { params: Promise<{ platform: string }> }) {
  const platform = (await ctx.params).platform as Platform;
  const s = await readSession();
  if (typeof s === "string") return NextResponse.redirect(`${appUrl()}/login`, 303);
  if (req.headers.get("origin") !== new URL(appUrl()).origin) return new NextResponse(null, { status: 403 });
  if (!PLATFORMS.includes(platform) || !connectors[platform].configured()) return new NextResponse(null, { status: 404 });
  const state = randomToken();
  const verifier = randomToken();
  (await cookies()).set("oauth", JSON.stringify({ platform, state, verifier, user: s.userId }),
    { ...cookieOptions(), path: "/connect", maxAge: 600 });
  // Returned as data: the page navigates there itself, since the CSP lets forms submit only to this site.
  return NextResponse.json({
    url: connectors[platform].authorizeUrl({
      state, challenge: sha256url(verifier), redirectUri: `${appUrl()}/connect/${platform}/callback` }),
  });
}
