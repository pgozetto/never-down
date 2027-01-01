import "server-only";
import { z } from "zod";
import { cleanVideos } from "./cleanup";
import { sql } from "./db";
import { notFor, postSchema, scheduleProblem } from "./schema";
import { UserError } from "./session";
import { changingSchedule } from "./wake";

const MESSAGES: Record<string, string> = {
  video_not_ready: "The video upload is not finished",
  video_deleted: "This video was already deleted to save space. Add it again in a new post",
  account_unavailable: "One of the accounts needs to be connected again",
};

/** Checks and schedules one post on several accounts. */
export async function schedulePost(userId: string, input: unknown) {
  const p = postSchema.parse(input);
  for (const t of [...p.targets, ...p.reminders]) {
    const problem = scheduleProblem(t.scheduledAt);
    if (problem) throw new UserError(problem);
  }
  if (new Set(p.targets.map((t) => t.accountId)).size !== p.targets.length) throw new UserError("Each account can be used once per post");
  if (new Set(p.reminders.map((t) => t.platform)).size !== p.reminders.length) throw new UserError("Each platform can have one reminder per post");
  const [v] = await sql<{ seconds: number | null; bytes: number }>(
    "select duration_sec::float8 as seconds, size_bytes::float8 as bytes from videos where id = $1 and user_id = $2", [p.videoId, userId]);
  const refused = v && (p.targets.map((t) => notFor(t.platform, v)).find(Boolean) ?? p.reminders.map((t) => notFor(t.platform, v, true)).find(Boolean));
  if (refused) throw new UserError(refused);
  const reminders = await Promise.all(p.reminders.map(async ({ title, ...t }) => {
    const [a] = await sql<{ id: string }>(
      `insert into social_accounts (user_id, platform, external_id, mode) values ($1, $2, 'reminder', 'reminder')
       on conflict (user_id, platform, external_id) do update set status = 'active' returning id`, [userId, t.platform]);
    return { ...t, accountId: a.id, settings: { title } };
  }));
  try {
    const [r] = await changingSchedule(() =>
      sql<{ id: string }>("select create_post($1, $2, $3, $4) as id", [userId, p.videoId, p.title, JSON.stringify([...p.targets, ...reminders])]));
    return r;
  } catch (e) {
    const known = e instanceof Error && MESSAGES[e.message];
    throw known ? new UserError(known) : e;
  }
}

const change = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reschedule"), at: z.iso.datetime({ offset: true }) }),
  z.object({ action: z.enum(["cancel", "retry", "mark_published"]) }),
]);

/** Moves, cancels, retries or settles one planned post. */
export async function changePost(userId: string, id: string, input: unknown) {
  const b = change.parse(input);
  const at = b.action === "reschedule" ? b.at : null;
  const problem = at && scheduleProblem(at);
  if (problem) throw new UserError(problem);
  const [r] = await changingSchedule(() =>
    sql<{ ok: boolean }>("select change_target($1, $2, $3, $4) as ok", [userId, z.uuid().parse(id), b.action, at]))
    .catch((e: Error) => { throw e.message === "account_unavailable" ? new UserError("Connect the account again first") : e.message === "video_deleted" ? new UserError(MESSAGES.video_deleted) : e; });
  if (!r.ok) throw new UserError("This post has already started or changed. Refresh to see its status.", 409);
  if (b.action === "cancel" || b.action === "mark_published") await cleanVideos();
}
