import { z } from "zod";
import { sql } from "@/lib/db";
import { scheduleProblem } from "@/lib/schema";
import { cleanVideos } from "@/lib/cleanup";
import { changingSchedule } from "@/lib/wake";
import { api, UserError } from "@/lib/session";

const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reschedule"), at: z.iso.datetime({ offset: true }) }),
  z.object({ action: z.enum(["cancel", "retry", "mark_published"]) }),
]);

export const PATCH = api<{ id: string }>(async (req, s, p) => {
  const b = body.parse(await req.json());
  const at = b.action === "reschedule" ? b.at : null;
  const problem = at && scheduleProblem(at);
  if (problem) throw new UserError(problem);
  const [r] = await changingSchedule(() =>
    sql<{ ok: boolean }>("select change_target($1, $2, $3, $4) as ok", [s.userId, z.uuid().parse(p.id), b.action, at]))
    .catch((e: Error) => { throw e.message === "account_unavailable" ? new UserError("Connect the account again first") : e; });
  if (!r.ok) throw new UserError("This post has already started or changed. Refresh to see its status.", 409);
  if (b.action === "cancel" || b.action === "mark_published") await cleanVideos();
});
