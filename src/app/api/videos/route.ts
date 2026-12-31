import { randomUUID } from "node:crypto";
import { sql } from "@/lib/db";
import { videoSchema } from "@/lib/schema";
import { api } from "@/lib/session";
import { uploadLink } from "@/lib/storage";

/** Step 1: reserve a private place for the file and return a short-lived upload link. */
export const POST = api(async (req, s) => {
  const v = videoSchema.parse(await req.json());
  const id = randomUUID();
  const path = `${s.userId}/${id}.${v.mime === "video/mp4" ? "mp4" : "mov"}`; // never built from the user's filename
  await sql("insert into videos (id, user_id, path, filename, mime, size_bytes, duration_sec) values ($1, $2, $3, $4, $5, $6, $7)",
    [id, s.userId, path, v.filename, v.mime, v.size, v.duration]);
  return { id, uploadUrl: await uploadLink(path, v.mime) };
});
