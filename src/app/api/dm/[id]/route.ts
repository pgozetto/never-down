import { z } from "zod";
import { audit, sql } from "@/lib/db";
import { planDms } from "@/lib/dm";
import { checkAccount, checkWords } from "@/lib/dm-rules";
import { dmRuleSchema, type DmRule } from "@/lib/schema";
import { api, UserError } from "@/lib/session";

type Params = { id: string };
const find = async (userId: string, id: string) => {
  const [r] = await sql<DmRule>("select * from dm_rules where id = $1 and user_id = $2", [z.uuid().parse(id), userId]);
  if (!r) throw new UserError("Auto DM not found", 404);
  return r;
};

/** Turns a rule on or off. Comments written while it was off are left alone. */
export const PATCH = api<Params>(async (req, s, p) => {
  const { active } = z.object({ active: z.boolean() }).parse(await req.json());
  const r = await find(s.userId, p.id);
  if (active) {
    await checkAccount(s.userId, r.account_id);
    await checkWords(s.userId, r.account_id, r.media_id, r.words, r.id);
  }
  await sql(`update dm_rules set active = $3, since = case when $3 and not active then now() else since end where id = $1 and user_id = $2`, [r.id, s.userId, active]);
  if (!active) await sql("delete from dm_messages where rule_id = $1 and user_id = $2 and status = 'waiting'", [r.id, s.userId]);
  await audit(s.userId, active ? "dm.on" : "dm.off", { words: r.words });
  await planDms();
});

export const PUT = api<Params>(async (req, s, p) => {
  const n = dmRuleSchema.parse(await req.json());
  const r = await find(s.userId, p.id);
  const moved = n.accountId !== r.account_id;
  if (moved) await checkAccount(s.userId, n.accountId);
  await checkWords(s.userId, n.accountId, n.mediaId, n.words, r.id);
  // A new account, new words or new posts count from now on, never for older comments.
  await sql(`update dm_rules set account_id = $8, words = $3, message = $4, reply = $5, media_id = $6, media_label = $7,
       since = case when account_id = $8 and words = $3::text[] and media_id is not distinct from $6::text then since else now() end,
       problem = case when account_id = $8 then problem end where id = $1 and user_id = $2`,
    [r.id, s.userId, n.words, n.message, n.reply, n.mediaId, n.mediaId && n.mediaLabel, n.accountId]);
  // The old account's comments cannot be answered by the new one.
  if (moved) await sql("delete from dm_messages where rule_id = $1 and user_id = $2 and status in ('waiting', 'sending')", [r.id, s.userId]);
  await audit(s.userId, "dm.changed", { words: n.words });
  await planDms();
});

export const DELETE = api<Params>(async (_req, s, p) => {
  const r = await find(s.userId, p.id);
  await sql("delete from dm_rules where id = $1 and user_id = $2", [r.id, s.userId]);
  await audit(s.userId, "dm.deleted", { words: r.words });
  await planDms();
});
