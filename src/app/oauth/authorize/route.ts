import { NextResponse } from "next/server";
import { ASK_COOKIE, checkAsk } from "@/lib/apps";
import { appUrl } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Keeps the request while the user signs in, then shows it on /connect. */
export function GET(req: Request) {
  const r = checkAsk(Object.fromEntries(new URL(req.url).searchParams));
  if ("error" in r) {
    const host = URL.parse(new URL(req.url).searchParams.get("client_id") ?? "")?.host;
    console.error("app sign-in refused", r.error, host?.slice(0, 100));
    return NextResponse.redirect(`${appUrl()}/connect?error=1`, 303);
  }
  const res = NextResponse.redirect(`${appUrl()}/connect`, 303);
  res.cookies.set(ASK_COOKIE, JSON.stringify(r.ask), { httpOnly: true, sameSite: "lax", secure: appUrl().startsWith("https:"), maxAge: 900, path: "/" });
  return res;
}
