import "server-only";
import { open, seal } from "./crypto";
import { sql } from "./db";
import { connectors } from "./platforms";
import { NeedsReconnect, type Tokens } from "./platforms/types";
import type { Platform } from "./schema";

type Row = { access_enc: string; refresh_enc: string | null; access_expires_at: string };

const unpack = (id: string, r: Row): Tokens => ({
  access: open(r.access_enc, `${id}:access`),
  refresh: r.refresh_enc ? open(r.refresh_enc, `${id}:refresh`) : null,
  expiresAt: new Date(r.access_expires_at),
});

export async function storeTokens(accountId: string, t: Tokens) {
  await sql(
    `insert into account_tokens (account_id, access_enc, refresh_enc, access_expires_at) values ($1, $2, $3, $4)
     on conflict (account_id) do update set access_enc = excluded.access_enc, refresh_enc = excluded.refresh_enc,
       access_expires_at = excluded.access_expires_at, updated_at = now(), refreshing_until = null`,
    [accountId, seal(t.access, `${accountId}:access`), t.refresh ? seal(t.refresh, `${accountId}:refresh`) : null, t.expiresAt.toISOString()]);
}

async function readRow(accountId: string): Promise<Row> {
  const [row] = await sql<Row>("select access_enc, refresh_enc, access_expires_at from account_tokens where account_id = $1", [accountId]);
  if (!row) throw new NeedsReconnect("Account is not connected");
  return row;
}

export const readTokens = async (accountId: string) => unpack(accountId, await readRow(accountId));

/** A working access token, renewed if needed. Only one process renews at a time: TikTok refresh tokens can change on use. */
export async function freshToken(accountId: string, platform: Platform): Promise<string> {
  const c = connectors[platform];
  for (let attempt = 0; attempt < 12; attempt++) {
    const row = await readRow(accountId);
    const t = unpack(accountId, row);
    if (t.expiresAt.getTime() - Date.now() > c.refreshMargin * 1000) return t.access;
    const lock = await sql(
      `update account_tokens set refreshing_until = now() + interval '45 seconds'
       where account_id = $1 and access_expires_at = $2 and (refreshing_until is null or refreshing_until < now())
       returning account_id`, [accountId, row.access_expires_at]);
    if (!lock.length) {
      await new Promise((r) => setTimeout(r, 1500));
      continue;
    }
    try {
      const next = await c.refresh(t);
      await storeTokens(accountId, next);
      return next.access;
    } catch (e) {
      await sql("update account_tokens set refreshing_until = null where account_id = $1", [accountId]);
      if (e instanceof NeedsReconnect)
        await sql("update social_accounts set status = 'needs_reconnect' where id = $1 and status = 'active'", [accountId]);
      throw e;
    }
  }
  throw new Error("Could not renew the login in time");
}
