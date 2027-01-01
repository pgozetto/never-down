import { z } from "zod";
import { sql } from "@/lib/db";
import { MAX_COVER_BYTES } from "@/lib/schema";
import { api, UserError } from "@/lib/session";
import { putFile, removeFile } from "@/lib/storage";

const coverPath = (userId: string, id: string) => `${userId}/${id}-cover.jpg`;

/** Only the owner, and only before the video is scheduled. */
async function editable(userId: string, raw: string) {
  const id = z.uuid().parse(raw);
  const [v] = await sql(
    "select 1 from videos v where id = $1 and user_id = $2 and status = 'ready' and not exists (select 1 from posts where video_id = v.id)", [id, userId]);
  if (!v) throw new UserError("Video not found", 404);
  return id;
}

export const PUT = api<{ id: string }>(async (req, s, p) => {
  const id = await editable(s.userId, p.id);
  const raw = new URL(req.url).searchParams.get("ms");
  const ms = raw === null ? null : z.coerce.number().int().min(0).max(86_400_000).parse(raw);
  if (Number(req.headers.get("content-length")) > MAX_COVER_BYTES) throw new UserError("The cover image is too big");
  const image = new Uint8Array(await req.arrayBuffer());
  if (image.length > MAX_COVER_BYTES) throw new UserError("The cover image is too big");
  if (image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff) throw new UserError("The cover must be a JPEG image");
  const path = coverPath(s.userId, id);
  await putFile(path, image, "image/jpeg");
  await sql("update videos set cover_path = $3, cover_ms = $4 where id = $1 and user_id = $2", [id, s.userId, path, ms]);
});

/** Back to the platform's own choice. */
export const DELETE = api<{ id: string }>(async (_req, s, p) => {
  const id = await editable(s.userId, p.id);
  await sql("update videos set cover_ms = null, cover_path = null where id = $1 and user_id = $2", [id, s.userId]);
  await removeFile(coverPath(s.userId, id));
});
