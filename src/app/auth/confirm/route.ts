import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { appUrl } from "@/lib/env";

/** Landing point for the sign-up email. Confirms the address but does not sign anyone in. */
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  const ok = await auth().api.verifyEmail({ query: { token } }).then(() => true, () => false);
  return NextResponse.redirect(`${appUrl()}/login?${ok ? "confirmed=1" : "error=link"}`, 303);
}
