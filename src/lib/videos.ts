import "server-only";
import { randomUUID } from "node:crypto";
import { allow, sql } from "./db";
import { MAX_VIDEO_BYTES, videoSchema } from "./schema";
import { UserError } from "./session";
import { downloadLink, removeFile, uploadLink } from "./storage";

/** Step 1: reserve a private place for the file and return a short-lived upload link. */
export async function reserveVideo(userId: string, input: unknown) {
  const v = videoSchema.parse(input);
  if (!(await allow(`upload:${userId}`, 60, 3600))) throw new UserError("Too many uploads. Wait an hour.", 429);
  const limit = Number(process.env.STORAGE_LIMIT_GB) * 1e9; // for a server with its own disk; not set = no limit
  if (limit) {
    const [{ used }] = await sql<{ used: number }>("select coalesce(sum(size_bytes), 0)::float8 as used from videos where purged_at is null");
    if (used + v.size > limit) throw new UserError("The video storage is full. Wait for planned videos to be posted, or remove some.");
  }
  const id = randomUUID();
  const path = `${userId}/${id}.${v.mime === "video/mp4" ? "mp4" : "mov"}`; // never built from the user's filename
  await sql("insert into videos (id, user_id, path, filename, mime, size_bytes, duration_sec) values ($1, $2, $3, $4, $5, $6, $7)",
    [id, userId, path, v.filename, v.mime, v.size, v.duration]);
  return { id, uploadUrl: await uploadLink(path, v.mime, v.size) };
}

/** Step 2: check what was really uploaded before anything can be scheduled with it. */
export async function checkVideo(userId: string, id: string) {
  const [v] = await sql<{ path: string }>("select path from videos where id = $1 and user_id = $2 and status = 'pending'", [id, userId]);
  if (!v) throw new UserError("Video not found", 404);
  const res = await fetch(await downloadLink(v.path, 60), { headers: { Range: "bytes=0-15" }, signal: AbortSignal.timeout(20_000) });
  if (res.status === 404) throw new UserError("The upload did not finish. Please try again.");
  if (res.status >= 500) throw new Error(`storage ${res.status}`);
  const head = Buffer.from(await res.arrayBuffer()).subarray(0, 16);
  const size = Number(/\/(\d+)$/.exec(res.headers.get("content-range") ?? "")?.[1] ?? 0);
  const looksLikeVideo = ["ftyp", "moov", "mdat", "wide", "free"].includes(head.subarray(4, 8).toString("latin1"));
  if (res.status !== 206 || !size || size > MAX_VIDEO_BYTES || !looksLikeVideo) {
    await removeFile(v.path);
    await sql("delete from videos where id = $1 and user_id = $2", [id, userId]);
    throw new UserError("That file is not a valid MP4 or MOV video");
  }
  await sql("update videos set status = 'ready', size_bytes = $3 where id = $1 and user_id = $2", [id, userId, size]);
  return { id };
}
