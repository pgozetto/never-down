import "server-only";
import { env } from "../env";
import { tiktokSettings } from "../schema";
import { call, form, inSeconds, NeedsReconnect, PlatformRejected, type Connector, type Tokens } from "./types";

const API = "https://open.tiktokapis.com/v2";
/**
 * TikTok lets an app publish directly, and publicly, only after an audit that tools for private use cannot pass.
 * Until then videos go to the user's TikTok inbox as drafts, which they can post publicly themselves.
 */
const directPost = () => process.env.TIKTOK_DIRECT_POST === "true";
const scope = () => (directPost() ? "video.publish" : "video.upload");
const CHUNK = 10 * 1024 * 1024;

/** Chunks are 5–64 MB and the last one takes the remainder. */
export function chunkPlan(size: number) {
  if (size < 2 * CHUNK) return { chunkSize: size, count: 1 };
  return { chunkSize: CHUNK, count: Math.floor(size / CHUNK) };
}

const REASONS: Record<string, string> = {
  unaudited_client_can_only_post_to_private_accounts:
    "TikTok has not audited this app yet. Until it does, set the TikTok account to private and choose “Only me”.",
  spam_risk_too_many_pending_share:
    "You have 5 TikTok drafts from the last 24 hours that are not posted yet. Post or discard them in TikTok, then try again.",
  spam_risk_too_many_posts: "TikTok's daily limit for posts made through apps was reached",
  spam_risk_user_banned_from_posting: "TikTok is blocking this account from posting",
  privacy_level_option_mismatch: "That privacy choice is not available on this TikTok account",
  reached_active_user_cap: "This app reached TikTok's daily limit of active users",
  duration_check: "The video length is not allowed on this TikTok account",
  file_format_check_failed: "TikTok does not accept this video format",
  frame_rate_check_failed: "TikTok does not accept this video's frame rate",
  picture_size_check_failed: "TikTok does not accept this video's resolution",
};

async function tt<T>(path: string, token: string, body: unknown): Promise<T> {
  const res = await call(API + path, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=UTF-8", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const b = (await res.json()) as { data?: T; error?: { code?: string; message?: string } };
  const code = b.error?.code;
  if (code && code !== "ok") {
    if (["access_token_invalid", "scope_not_authorized", "scope_permission_missed"].includes(code))
      throw new NeedsReconnect("TikTok login expired");
    if (["rate_limit_exceeded", "internal_error"].includes(code)) throw new Error("TikTok is busy");
    throw new PlatformRejected(REASONS[code] ?? b.error?.message ?? code);
  }
  if (!res.ok || !b.data) throw new PlatformRejected(`TikTok refused the request (${res.status})`);
  return b.data;
}

export type CreatorInfo = {
  creator_nickname: string; creator_username?: string; privacy_level_options: string[];
  comment_disabled: boolean; duet_disabled: boolean; stitch_disabled: boolean; max_video_post_duration_sec: number;
};
export const creatorInfo = (token: string) => tt<CreatorInfo>("/post/publish/creator_info/query/", token, {});

async function tokenCall(params: Record<string, string>): Promise<Tokens & { scope: string }> {
  const res = await call(`${API}/oauth/token/`, form({
    client_key: env("TIKTOK_CLIENT_KEY"), client_secret: env("TIKTOK_CLIENT_SECRET"), ...params,
  }));
  const b = (await res.json()) as {
    access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string };
  if (!b.access_token || !b.refresh_token) {
    if (b.error === "invalid_client") throw new Error("TikTok app keys are wrong");
    throw new NeedsReconnect("TikTok did not accept the login");
  }
  return { access: b.access_token, refresh: b.refresh_token, expiresAt: inSeconds(b.expires_in ?? 7200), scope: b.scope ?? "" };
}

export const tiktok: Connector = {
  platform: "tiktok",
  mode: () => (directPost() ? "auto" : "draft"),
  configured: () => !!(process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET),

  authorizeUrl: ({ state, redirectUri }) =>
    "https://www.tiktok.com/v2/auth/authorize/?" +
    new URLSearchParams({
      client_key: env("TIKTOK_CLIENT_KEY"), redirect_uri: redirectUri, response_type: "code",
      scope: `user.info.basic,${scope()}`, state,
    }),

  async exchange({ code, redirectUri }) {
    const { scope: granted, ...tokens } = await tokenCall({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
    if (!granted.includes(scope())) throw new PlatformRejected("Allow posting when TikTok asks");
    const res = await call(`${API}/user/info/?fields=open_id,avatar_url,display_name`,
      { headers: { Authorization: `Bearer ${tokens.access}` } });
    const u = ((await res.json()) as {
      data?: { user?: { open_id: string; avatar_url?: string; display_name?: string } } }).data?.user;
    if (!u) throw new PlatformRejected("TikTok did not return the profile");
    return {
      tokens,
      identities: [{ externalId: u.open_id, username: null, displayName: u.display_name ?? null, avatarUrl: u.avatar_url ?? null }],
    };
  },

  refreshMargin: 15 * 60,
  async refresh(t) {
    if (!t.refresh) throw new NeedsReconnect("TikTok login expired");
    return tokenCall({ grant_type: "refresh_token", refresh_token: t.refresh });
  },
  async revoke(t) {
    await call(`${API}/oauth/revoke/`, form({
      client_key: env("TIKTOK_CLIENT_KEY"), client_secret: env("TIKTOK_CLIENT_SECRET"), token: t.access,
    }));
  },

  async publish({ token, mode, caption, settings, video, cover, step, save, timeLeft }) {
    const draft = mode === "draft";
    const parsed = tiktokSettings.safeParse(settings);
    if (!draft && !parsed.success)
      throw new PlatformRejected("This post was planned as a TikTok draft. Remove it and schedule it again to post it directly.");
    const s = draft ? null : parsed.data!;
    const plan = chunkPlan(video.size);

    // Nothing is posted before the last chunk arrives, so until then it is safe to start over.
    const expired = Number(step.initAt ?? 0) < Date.now() - 50 * 60_000; // upload links last one hour
    if (!step.publishId || (!step.lastChunkSent && expired)) {
      const d = await tt<{ publish_id: string; upload_url: string }>(draft ? "/post/publish/inbox/video/init/" : "/post/publish/video/init/", token, {
        ...(s && { post_info: {
          title: caption, privacy_level: s.privacy,
          disable_comment: !s.comment, disable_duet: !s.duet, disable_stitch: !s.stitch,
          brand_content_toggle: s.paidPartnership, brand_organic_toggle: s.ownBrand, is_aigc: s.aiGenerated,
          ...(cover?.ms != null && { video_cover_timestamp_ms: cover.ms }), // TikTok takes no separate image
        } }), // a draft cannot carry a caption or choices
        source_info: { source: "FILE_UPLOAD", video_size: video.size, chunk_size: plan.chunkSize, total_chunk_count: plan.count },
      });
      if (!d.upload_url.startsWith("https://")) throw new PlatformRejected("TikTok returned an unsafe upload link");
      step = { publishId: d.publish_id, uploadUrl: d.upload_url, chunk: 0, initAt: Date.now() };
      await save(step);
    }

    while (!step.lastChunkSent) {
      if (timeLeft() < 75_000) return { kind: "wait", step, seconds: 0 };
      const i = Number(step.chunk);
      const last = i === plan.count - 1;
      const start = i * plan.chunkSize;
      const end = last ? video.size - 1 : start + plan.chunkSize - 1;
      const body = await video.read(start, end);
      if (last) await save((step = { ...step, lastChunkSent: true })); // saved BEFORE sending: from here it may post
      let res: Response;
      try {
        res = await call(String(step.uploadUrl), {
          method: "PUT", body, headers: { "Content-Type": video.mime, "Content-Range": `bytes ${start}-${end}/${video.size}` },
        }, 70_000);
      } catch (e) {
        if (!last) throw e;
        return { kind: "wait", step, seconds: 60 }; // unclear: ask for the status instead of sending again
      }
      if (res.status === 416 && !last) {
        // TikTok and this app disagree about the position. Nothing was posted, so use a new upload.
        await save({});
        throw new Error("TikTok asked to restart the upload");
      }
      if (![200, 201, 206].includes(res.status)) throw new PlatformRejected(`TikTok refused the video file (${res.status})`);
      if (!last) await save((step = { ...step, chunk: i + 1 }));
      else return { kind: "wait", step, seconds: 45 };
    }

    const st = await tt<{ status: string; fail_reason?: string; publicaly_available_post_id?: (string | number)[] }>(
      "/post/publish/status/fetch/", token, { publish_id: step.publishId });
    if (st.status === "PUBLISH_COMPLETE")
      return { kind: "done", externalId: String(st.publicaly_available_post_id?.[0] ?? step.publishId), url: null };
    if (st.status === "SEND_TO_USER_INBOX") return { kind: "handoff" };
    if (st.status === "FAILED")
      throw new PlatformRejected(REASONS[st.fail_reason ?? ""] ?? `TikTok could not publish the video (${st.fail_reason ?? "unknown"})`);
    if (Number(step.initAt) < Date.now() - 2 * 3_600_000)
      return { kind: "review", message: "TikTok received the video but never confirmed it. Check your profile before posting again." };
    return { kind: "wait", step, seconds: 60 };
  },
};
