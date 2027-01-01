import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { auth } from "./auth";
import { appUrl } from "./env";

export type Session = { userId: string; email: string };

/** The request's headers with the cookies as they are now. A session replaced during this request is only in cookies(). */
export async function authHeaders(): Promise<Headers> {
  const h = new Headers(await headers());
  h.set("cookie", (await cookies()).getAll().map((c) => `${c.name}=${encodeURIComponent(c.value)}`).join("; "));
  return h;
}

/** "none" = signed out, "setup" = signed in but two-step login is not turned on yet, so nothing else opens. */
export async function readSession(): Promise<Session | "none" | "setup"> {
  const s = await auth().api.getSession({ headers: await authHeaders() }); // looked up in the database every time
  if (!s) return "none";
  if (!s.user.twoFactorEnabled) return "setup";
  return { userId: s.user.id, email: s.user.email };
}

export async function requirePage(): Promise<Session> {
  const s = await readSession();
  if (s === "none") redirect("/login");
  if (s === "setup") redirect("/mfa");
  return s;
}

/** An error whose message is safe to show to the user. */
export class UserError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export const cookieOptions = () => ({
  httpOnly: true, secure: appUrl().startsWith("https://"), sameSite: "lax" as const, path: "/",
});

/** Remembers which alert device this browser is, so that signing out here also stops its alerts. */
export const DEVICE_COOKIE = "never-down.device";

type Ctx<P> = { params: Promise<P> };

/** Wraps API routes: two-step session, same-origin check on writes, and no internal details in errors. */
export function api<P = Record<string, never>>(fn: (req: Request, s: Session, params: P) => Promise<unknown>) {
  return async (req: Request, ctx: Ctx<P>) => {
    try {
      if (req.method !== "GET" && req.headers.get("origin") !== new URL(appUrl()).origin)
        throw new UserError("Request blocked", 403);
      const s = await readSession();
      if (typeof s === "string") throw new UserError("Please sign in again", 401);
      return NextResponse.json((await fn(req, s, await ctx.params)) ?? { ok: true }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (e) {
      if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: e.status });
      if (e instanceof ZodError || e instanceof SyntaxError)
        return NextResponse.json(
          { error: e instanceof ZodError ? (e.issues[0]?.message ?? "Invalid data") : "Invalid data" }, { status: 400 });
      console.error("api error", e instanceof Error ? e.message : e);
      return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
    }
  };
}
