import { z } from "zod";
import { readAs } from "@/lib/db";
import { api } from "@/lib/session";

export const GET = api(async (req, s) => {
  const q = new URL(req.url).searchParams;
  const date = z.iso.datetime({ offset: true });
  const targets = await readAs(s.userId,
    `select t.id, t.post_id, t.account_id, t.platform, t.caption, t.scheduled_at, t.status, t.error, t.external_url,
       json_build_object('title', p.title) as posts,
       json_build_object('username', a.username, 'display_name', a.display_name, 'mode', a.mode, 'profile', a.profile) as social_accounts
     from post_targets t join posts p on p.id = t.post_id join social_accounts a on a.id = t.account_id
     where t.scheduled_at >= $1 and t.scheduled_at < $2 and t.status <> 'cancelled'
     order by t.scheduled_at, t.platform limit 1000`, [date.parse(q.get("from")), date.parse(q.get("to"))]);
  return { targets };
});
