import { z } from "zod";
import { sql } from "@/lib/db";
import { MAX_VIDEO_BYTES } from "@/lib/schema";
import { api, UserError } from "@/lib/session";
import { downloadLink, removeFile } from "@/lib/storage";

/** Step 2: check what was really uploaded before anything can be scheduled with it. */
export const POST = api<{ id: string }>(async (_req, s, p) => {
  const id = z.uuid().parse(p.id);
  const [v] = await sql<{ path: string }>("select path from videos where id = $1 and user_id = $2 and status = 'pending'", [id, s.userId]);
  if (!v) throw new UserError("Video not found", 404);
  const res = await fetch(await downloadLink(v.path, 60), { headers: { Range: "bytes=0-15" }, signal: AbortSignal.timeout(20_000) });
  if (res.status === 404) throw new UserError("The upload did not finish. Please try again.");
  if (res.status >= 500) throw new Error(`storage ${res.status}`);
  const head = Buffer.from(await res.arrayBuffer()).subarray(0, 16);
  const size = Number(/\/(\d+)$/.exec(res.headers.get("content-range") ?? "")?.[1] ?? 0);
  const looksLikeVideo = ["ftyp", "moov", "mdat", "wide", "free"].includes(head.subarray(4, 8).toString("latin1"));
  if (res.status !== 206 || !size || size > MAX_VIDEO_BYTES || !looksLikeVideo) {
    await removeFile(v.path);
    await sql("delete from videos where id = $1 and user_id = $2", [id, s.userId]);
    throw new UserError("That file is not a valid MP4 or MOV video");
  }
  await sql("update videos set status = 'ready', size_bytes = $3 where id = $1 and user_id = $2", [id, s.userId, size]);
  return { id };
});
