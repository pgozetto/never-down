import { notFound } from "next/navigation";
import { z } from "zod";
import { PostNow, type PostNowData } from "@/components/post-now";
import { readAs } from "@/lib/db";
import { requirePage } from "@/lib/session";
import { downloadLink } from "@/lib/storage";

/** Opened from an alert: everything needed to post one video by hand. */
export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requirePage();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const [t] = await readAs<Omit<PostNowData, "coverUrl"> & { cover_path: string | null }>(s.userId,
    `select t.id, t.platform, t.caption, t.status, t.scheduled_at, p.title, t.settings ->> 'title' as video_title,
       v.filename, v.mime, v.size_bytes::float8 as size, v.cover_path, a.mode
     from post_targets t join posts p on p.id = t.post_id join videos v on v.id = p.video_id
       join social_accounts a on a.id = t.account_id
     where t.id = $1 and (a.mode = 'reminder' or (a.mode = 'draft' and t.status in ('ready', 'published', 'cancelled')))`, [id.data]);
  if (!t) notFound();
  const { cover_path, ...post } = t;
  return <PostNow t={{ ...post, coverUrl: cover_path && post.status !== "published" && post.status !== "cancelled" ? await downloadLink(cover_path, 3600, "cover.jpg") : null }} />;
}
