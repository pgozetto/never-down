import "server-only";
import { sql } from "./db";
import type { DmRule } from "./schema";
import { UserError } from "./session";
import { plain } from "./words";

/** Two rules for the same posts must not fight over a word. */
export async function checkWords(userId: string, accountId: string, mediaId: string | null, words: string[], except?: string) {
  const others = await sql<Pick<DmRule, "words">>(
    `select words from dm_rules where user_id = $1 and account_id = $2 and active and media_id is not distinct from $3
       and id is distinct from $4::uuid`, [userId, accountId, mediaId, except ?? null]);
  const taken = new Set(others.flatMap((o) => o.words.map(plain)));
  const clash = words.find((w) => taken.has(plain(w)));
  if (clash) throw new UserError(`Another Auto DM already uses the word “${clash}” for the same posts`);
}
export async function checkAccount(userId: string, accountId: string) {
  const [a] = await sql<{ external_id: string }>(
    "select external_id from social_accounts where id = $1 and user_id = $2 and platform = 'instagram' and mode = 'auto' and status = 'active'", [accountId, userId]);
  if (!a) throw new UserError("Connect your Instagram account first");
  return a.external_id;
}
