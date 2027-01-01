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
  if (n.accountId !== r.account_id) throw new UserError("To use another account, create a new Auto DM");
  await checkWords(s.userId, r.account_id, n.mediaId, n.words, r.id);
  // New words or posts count from now on, never for older comments.
  await sql(`update dm_rules set words = $3, message = $4, reply = $5, media_id = $6, media_label = $7,
       since = case when words = $3::text[] and media_id is not distinct from $6::text then since else now() end where id = $1 and user_id = $2`,
    [r.id, s.userId, n.words, n.message, n.reply, n.mediaId, n.mediaId && n.mediaLabel]);
  await audit(s.userId, "dm.changed", { words: n.words });
  await planDms();
});

export const DELETE = api<Params>(async (_req, s, p) => {
  const r = await find(s.userId, p.id);
  await sql("delete from dm_rules where id = $1 and user_id = $2", [r.id, s.userId]);
  await audit(s.userId, "dm.deleted", { words: r.words });
  await planDms();
});
