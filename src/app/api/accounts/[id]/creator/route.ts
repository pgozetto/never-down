import { z } from "zod";
import { readAs } from "@/lib/db";
import { creatorInfo } from "@/lib/platforms/tiktok";
import { NeedsReconnect, PlatformRejected } from "@/lib/platforms/types";
import { api, UserError } from "@/lib/session";
import { freshToken } from "@/lib/tokens";

/** TikTok requires showing the creator's live name and allowed options before each post. */
export const GET = api<{ id: string }>(async (_req, s, p) => {
  const id = z.uuid().parse(p.id);
  const [a] = await readAs(s.userId,
    "select id from social_accounts where id = $1 and platform = 'tiktok' and status = 'active'", [id]);
  if (!a) throw new UserError("Account not found", 404);
  try {
    const c = await creatorInfo(await freshToken(id, "tiktok"));
    return {
      nickname: c.creator_nickname, privacy: c.privacy_level_options, maxSeconds: c.max_video_post_duration_sec,
      commentOff: c.comment_disabled, duetOff: c.duet_disabled, stitchOff: c.stitch_disabled,
    };
  } catch (e) {
    if (e instanceof NeedsReconnect) throw new UserError("Connect TikTok again first");
    if (e instanceof PlatformRejected) throw new UserError(e.message);
    throw e;
  }
});
