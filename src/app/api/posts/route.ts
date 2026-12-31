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
  for (const t of p.targets) {
    const problem = scheduleProblem(t.scheduledAt);
    if (problem) throw new UserError(problem);
  }
  if (new Set(p.targets.map((t) => t.accountId)).size !== p.targets.length) throw new UserError("Each account can be used once per post");
  try {
    const [r] = await changingSchedule(() =>
      sql<{ id: string }>("select create_post($1, $2, $3, $4) as id", [s.userId, p.videoId, p.title, JSON.stringify(p.targets)]));
    return r;
  } catch (e) {
    const known = e instanceof Error && MESSAGES[e.message];
    throw known ? new UserError(known) : e;
  }
});
