import { sql } from "@/lib/db";
import { postSchema, scheduleProblem } from "@/lib/schema";
import { changingSchedule } from "@/lib/wake";
import { api, UserError } from "@/lib/session";

const MESSAGES: Record<string, string> = {
  video_not_ready: "The video upload is not finished",
  account_unavailable: "One of the accounts needs to be connected again",
};

export const POST = api(async (req, s) => {
  const p = postSchema.parse(await req.json());
  for (const t of [...p.targets, ...p.reminders]) {
    const problem = scheduleProblem(t.scheduledAt);
    if (problem) throw new UserError(problem);
  }
  if (new Set(p.targets.map((t) => t.accountId)).size !== p.targets.length) throw new UserError("Each account can be used once per post");
  if (new Set(p.reminders.map((t) => t.platform)).size !== p.reminders.length) throw new UserError("Each platform can have one reminder per post");
  const reminders = await Promise.all(p.reminders.map(async ({ title, ...t }) => {
    const [a] = await sql<{ id: string }>(
      `insert into social_accounts (user_id, platform, external_id, mode) values ($1, $2, 'reminder', 'reminder')
       on conflict (user_id, platform, external_id) do update set status = 'active' returning id`, [s.userId, t.platform]);
    return { ...t, accountId: a.id, settings: { title } };
  }));
  try {
    const [r] = await changingSchedule(() =>
      sql<{ id: string }>("select create_post($1, $2, $3, $4) as id", [s.userId, p.videoId, p.title, JSON.stringify([...p.targets, ...reminders])]));
    return r;
  } catch (e) {
    const known = e instanceof Error && MESSAGES[e.message];
    throw known ? new UserError(known) : e;
  }
});
