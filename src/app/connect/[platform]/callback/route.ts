import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { safeEqual, signText } from "@/lib/crypto";
import { audit, sql } from "@/lib/db";
import { dmLoginChanged } from "@/lib/dm";
import { appUrl } from "@/lib/env";
import { connectors } from "@/lib/platforms";
import { PlatformRejected } from "@/lib/platforms/types";
import type { Platform } from "@/lib/schema";
import { cookieOptions, readSession } from "@/lib/session";
import { storeTokens } from "@/lib/tokens";

export async function GET(req: Request, ctx: { params: Promise<{ platform: string }> }) {
  const back = (q: Record<string, string>) => NextResponse.redirect(`${appUrl()}/accounts?${new URLSearchParams(q.error ? { ...q, sig: signText(q.error) } : q)}`, 303);
  const { platform } = await ctx.params;
  const jar = await cookies();
  const raw = jar.get("oauth")?.value;
  jar.set("oauth", "", { ...cookieOptions(), path: "/connect", maxAge: 0 }); // one use only
  const s = await readSession();
  if (typeof s === "string") return NextResponse.redirect(`${appUrl()}/login`, 303);
  const q = new URL(req.url).searchParams;
  let saved: { platform: string; state: string; verifier: string; user: string };
  try {
    saved = JSON.parse(raw ?? "");
  } catch {
    return back({ error: "The connection took too long. Please try again." });
  }
  if (saved.platform !== platform || saved.user !== s.userId || !safeEqual(saved.state, q.get("state") ?? ""))
    return back({ error: "The connection could not be verified. Please try again." });
  const code = q.get("code");
  if (!code) return back({ error: "The connection was cancelled." });

  try {
    const connector = connectors[platform as Platform];
    const { tokens, identities } = await connector.exchange({
      code, verifier: saved.verifier, redirectUri: `${appUrl()}/connect/${platform}/callback` });
    // Stays "needs_reconnect" until the tokens are safely stored.
    for (const identity of identities) {
      const [a] = await sql<{ id: string }>(
      `insert into social_accounts (user_id, platform, external_id, username, display_name, avatar_url, status, mode)
       values ($1, $2, $3, $4, $5, $6, 'needs_reconnect', $7)
       on conflict (user_id, platform, external_id) do update set username = excluded.username,
         display_name = excluded.display_name, avatar_url = excluded.avatar_url, status = excluded.status, mode = excluded.mode
       returning id`,
      [s.userId, platform, identity.externalId, identity.username, identity.displayName, identity.avatarUrl, connector.mode?.() ?? "auto"]);
      await storeTokens(a.id, tokens);
      await sql("update social_accounts set status = 'active' where id = $1", [a.id]);
    }
    if (platform === "instagram") await dmLoginChanged();
    await audit(s.userId, "account.connected", { platform });
    return back({ connected: platform });
  } catch (e) {
    if (e instanceof PlatformRejected) return back({ error: e.message });
    console.error("connect failed", platform, e instanceof Error ? e.message : "unknown");
    return back({ error: "The account could not be connected. Please try again." });
  }
}
