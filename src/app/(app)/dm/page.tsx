import { AutoDm } from "@/components/auto-dm";
import { readAs } from "@/lib/db";
import type { AccountRow, DmMessage, DmRule } from "@/lib/schema";
import { requirePage } from "@/lib/session";

export default async function DmPage() {
  const s = await requirePage();
  const [accounts, rules, log] = await Promise.all([
    readAs<AccountRow>(s.userId, "select id, platform, username, display_name, avatar_url, status, mode, profile from social_accounts where platform = 'instagram' and mode = 'auto' and status <> 'disconnected' order by created_at"),
    readAs<DmRule>(s.userId, `select r.id, r.account_id, r.words, r.message, r.reply, r.media_id, r.media_label, r.active, r.problem,
      (select count(*)::int from dm_messages d where d.rule_id = r.id and d.status = 'sent') as sent
      from dm_rules r join social_accounts a on a.id = r.account_id where a.status <> 'disconnected' order by r.created_at desc`),
    readAs<DmMessage>(s.userId, "select id, rule_id, username, status, error, created_at from dm_messages order by created_at desc limit 30"),
  ]);
  return <AutoDm accounts={accounts} rules={rules} log={log} />;
}
