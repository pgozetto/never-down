import { z } from "zod";
import { checkAccount } from "@/lib/dm-rules";
import { recentMedia } from "@/lib/platforms/instagram";
import { NeedsReconnect, PlatformRejected } from "@/lib/platforms/types";
import { api, UserError } from "@/lib/session";
import { freshToken } from "@/lib/tokens";

/** The newest posts, to choose one from. */
export const GET = api(async (req, s) => {
  const id = z.uuid().parse(new URL(req.url).searchParams.get("account"));
  const ig = await checkAccount(s.userId, id);
  try {
    const posts = await recentMedia(await freshToken(id, "instagram"), ig, "id,caption,media_type,thumbnail_url,media_url,timestamp", 30);
    return posts.map((m) => ({ id: m.id, label: (m.caption?.trim().split("\n")[0] || "No caption").slice(0, 100),
      image: m.thumbnail_url ?? (m.media_type === "VIDEO" ? null : m.media_url ?? null) }));
  } catch (e) {
    if (e instanceof NeedsReconnect) throw new UserError("Connect Instagram again first");
    if (e instanceof PlatformRejected) throw new UserError(e.message);
    throw e;
  }
});
