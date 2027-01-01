import "server-only";
import { sql } from "./db";
import { removeFile } from "./storage";

/** Deletes the files of videos that are no longer needed. A failure is only logged: the next run tries again. */
export async function cleanVideos() {
  try {
    await sql("select expire_videos()");
    const old = await sql<{ id: string; path: string; cover_path: string | null }>(
      "select id, path, cover_path from videos where status = 'deleted' and purged_at is null order by created_at limit 20");
    for (const v of old) {
      await removeFile(v.path);
      if (v.cover_path) await removeFile(v.cover_path);
      await sql("update videos set purged_at = now() where id = $1", [v.id]);
    }
  } catch (e) {
    console.error("video cleanup failed", e instanceof Error ? e.message : "unknown");
  }
}
