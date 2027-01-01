import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { safeEqual } from "./crypto";
import { audit, sql } from "./db";
import { appUrl } from "./env";
import { warnUser } from "./push";

/*
 * A small OAuth 2.1 server for one purpose: the user's own Claude. Only public clients with PKCE, no open registration,
 * and codes go only to the addresses below, so no other app can ask for access.
 * https://claude.com/docs/connectors/building/authentication
 */
export const SCOPE = "never-down";
export const mcpUrl = () => `${appUrl()}/mcp`;
const CLIENT_HOSTS = ["claude.ai", "claude.com"]; // Claude identifies itself with an address on its own site
const CALLBACKS = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"];
const ACCESS_SECONDS = 3600;
const REFRESH_SECONDS = 90 * 86_400;

export class GrantError extends Error {}
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
/** Junk is refused before it can wake the database. */
const looksReal = (s: string | null) => { if (!/^[\w-]{43}$/.test(s ?? "")) throw new GrantError("invalid_grant"); return s!; };
const secret = () => randomBytes(32).toString("base64url");
const parse = (s: string) => { try { return new URL(s); } catch { return null; } };

function clientName(id: string, redirect: string): string | null {
  const c = parse(id), r = parse(redirect);
  if (!c || !r || c.protocol !== "https:" || !CLIENT_HOSTS.includes(c.host) || c.username || c.password) return null;
  if (CALLBACKS.includes(redirect)) return "Claude";
  // Claude Code listens on the user's own computer, on a port that changes.
  if (r.protocol === "http:" && ["localhost", "127.0.0.1"].includes(r.hostname) && r.pathname === "/callback" && !r.search && !r.hash && !r.username && !r.password) return "Claude Code";
  return null;
}
const sameResource = (s: string) => s.replace(/\/$/, "") === mcpUrl();

export type Ask = { client_id: string; redirect_uri: string; state?: string; code_challenge: string };
/** Checks what an app asks for. Nothing is ever sent to an address that failed this check. */
export function checkAsk(q: Record<string, string | undefined>): { ask: Ask; name: string } | { error: string } {
  const { client_id = "", redirect_uri = "", state, code_challenge = "" } = q;
  const name = clientName(client_id, redirect_uri);
  if (!name) return { error: "This app is not allowed. Only Claude can connect to Never Down." };
  if (q.response_type !== "code" || q.code_challenge_method !== "S256" || !/^[\w-]{43}$/.test(code_challenge) || (q.resource && !sameResource(q.resource)))
    return { error: "The request from Claude was not complete. Start again from Claude." };
  return { ask: { client_id, redirect_uri, state, code_challenge }, name };
}
export const ASK_COOKIE = "never-down.connect";
/** Checked again, because a cookie can be changed in the browser. */
export function readAsk(cookie: string | undefined) {
  try {
    const r = checkAsk({ ...JSON.parse(cookie ?? ""), response_type: "code", code_challenge_method: "S256" });
    return "error" in r ? null : r;
  } catch { return null; }
}
const back = (a: Ask, q: Record<string, string>) => {
  const u = new URL(a.redirect_uri);
  for (const [k, v] of Object.entries({ ...q, ...(a.state !== undefined && { state: a.state }), iss: appUrl() })) u.searchParams.set(k, v);
  return u.toString();
};
export const denyUrl = (a: Ask) => back(a, { error: "access_denied" });
export async function approveUrl(userId: string, a: Ask, name: string) {
  const code = secret();
  await sql(`insert into app_codes (hash, user_id, name, client_id, redirect_uri, challenge, expires_at)
     values ($1, $2, $3, $4, $5, $6, now() + interval '2 minutes')`, [hash(code), userId, name, a.client_id, a.redirect_uri, a.code_challenge]);
  return back(a, { code });
}

async function issue(connection: string) {
  const access = secret(), refresh = secret();
  await sql(`insert into app_tokens (hash, connection_id, kind, expires_at)
     values ($2, $1, 'access', now() + make_interval(secs => $4)), ($3, $1, 'refresh', now() + make_interval(secs => $5))`,
    [connection, hash(access), hash(refresh), ACCESS_SECONDS, REFRESH_SECONDS]);
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_SECONDS, refresh_token: refresh, scope: SCOPE };
}

export async function exchange(f: URLSearchParams) {
  const resource = f.get("resource");
  if (resource && !sameResource(resource)) throw new GrantError("invalid_target");
  const client = f.get("client_id") ?? "";
  if (f.get("grant_type") === "authorization_code") {
    // Deleted as it is read, so a code can never be used twice.
    const [c] = await sql<{ user_id: string; name: string; client_id: string; redirect_uri: string; challenge: string; fresh: boolean }>(
      "delete from app_codes where hash = $1 returning *, expires_at > now() as fresh", [hash(looksReal(f.get("code")))]);
    const proof = createHash("sha256").update(f.get("code_verifier") ?? "").digest("base64url");
    if (!c?.fresh || c.client_id !== client || c.redirect_uri !== f.get("redirect_uri") || !safeEqual(proof, c.challenge)) throw new GrantError("invalid_grant");
    const [n] = await sql<{ id: string }>("insert into app_connections (user_id, name, client_id) values ($1, $2, $3) returning id", [c.user_id, c.name, c.client_id]);
    await audit(c.user_id, "app.connected", { title: c.name });
    await warnUser(c.user_id, `${c.name} was connected to Never Down`);
    return issue(n.id);
  }
  if (f.get("grant_type") === "refresh_token") {
    const key = hash(looksReal(f.get("refresh_token")));
    const [t] = await sql<{ connection_id: string; user_id: string; name: string; reused: boolean }>(
      `update app_tokens t set used_at = coalesce(t.used_at, now()) from app_connections c
       where t.hash = $1 and t.kind = 'refresh' and t.expires_at > now() and c.id = t.connection_id and c.client_id = $2
       returning t.connection_id, c.user_id, c.name, t.used_at < now() - interval '1 minute' as reused`, [key, client]);
    if (!t) throw new GrantError("invalid_grant");
    // A minute of grace, for a reply that got lost on the way. After that, somebody else has a copy.
    if (t.reused) {
      await sql("delete from app_connections where id = $1", [t.connection_id]);
      await audit(t.user_id, "app.disconnected", { title: t.name, error: "An old key was used again, so access was closed" });
      throw new GrantError("invalid_grant");
    }
    return issue(t.connection_id);
  }
  throw new GrantError("unsupported_grant_type");
}

/** The user behind a request from a connected app, or null. */
export async function appUser(authorization: string | null): Promise<string | null> {
  const token = /^Bearer ([\w-]{43})$/i.exec(authorization ?? "")?.[1];
  if (!token) return null;
  const [c] = await sql<{ user_id: string }>(
    `update app_connections c set last_used_at = now() from app_tokens t, "user" u
     where t.hash = $1 and t.kind = 'access' and t.expires_at > now() and c.id = t.connection_id and u.id = c.user_id and u."twoFactorEnabled"
     returning c.user_id`, [hash(token)]);
  return c?.user_id ?? null;
}
export const disconnectApps = (userId: string) => sql("delete from app_connections where user_id = $1", [userId]);

export async function cleanApps() {
  await sql("delete from app_codes where expires_at < now()");
  await sql("delete from app_tokens where expires_at < now()");
  await sql("delete from app_connections c where not exists (select 1 from app_tokens t where t.connection_id = c.id)");
}
