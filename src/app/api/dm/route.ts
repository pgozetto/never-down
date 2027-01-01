import { audit, sql } from "@/lib/db";
import { planDms } from "@/lib/dm";
import { checkAccount, checkWords } from "@/lib/dm-rules";
import { dmRuleSchema } from "@/lib/schema";
import { api, UserError } from "@/lib/session";

export const POST = api(async (req, s) => {
  const r = dmRuleSchema.parse(await req.json());
  await checkAccount(s.userId, r.accountId);
  await checkWords(s.userId, r.accountId, r.mediaId, r.words);
  const [row] = await sql<{ id: string }>(
    `insert into dm_rules (user_id, account_id, words, message, reply, media_id, media_label)
     select $1, $2, $3, $4, $5, $6, $7 where (select count(*) from dm_rules where user_id = $1) < 30 returning id`,
    [s.userId, r.accountId, r.words, r.message, r.reply, r.mediaId, r.mediaId && r.mediaLabel]);
  if (!row) throw new UserError("You can have up to 30 Auto DMs. Delete one first.");
  await audit(s.userId, "dm.created", { words: r.words });
  await planDms();
  return row;
});
