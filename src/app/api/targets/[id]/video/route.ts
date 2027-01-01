import { z } from "zod";
import { readAs } from "@/lib/db";
import { api, UserError } from "@/lib/session";
import { downloadLink } from "@/lib/storage";

/** A short-lived link to the post's video, for posting it by hand. */
export const GET = api<{ id: string }>(async (_req, s, p) => {
  const [v] = await readAs<{ path: string; filename: string }>(s.userId,
    `select v.path, v.filename from post_targets t join posts p on p.id = t.post_id join videos v on v.id = p.video_id
     where t.id = $1 and v.status = 'ready'`, [z.uuid().parse(p.id)]);
  if (!v) throw new UserError("This video was already deleted from Never Down", 404);
  return { url: await downloadLink(v.path, 3600, v.filename) };
});
