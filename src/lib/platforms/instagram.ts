import "server-only";
import { env } from "../env";
import { instagramSettings } from "../schema";
import { call, form, inSeconds, NeedsReconnect, PlatformRejected, type Connector } from "./types";

// Instagram API with Unified Login, the setup Meta recommends for new apps.
const graph = () => `https://graph.facebook.com/${process.env.META_API_VERSION || "v27.0"}`;
const NEVER = 10 * 365 * 86_400; // the login lasts until it is removed, unless the configuration at Meta says otherwise

type IgError = { error?: { message?: string; code?: number; error_user_msg?: string; is_transient?: boolean } };
/** Meta's own words are kept in `reason`, because several different causes share these error codes. */
export class MissingPermission extends PlatformRejected {
  constructor(public reason: string) {
    super("Instagram says a permission is missing. Connect it again and allow everything it asks.");
  }
}

async function ig<T>(url: string, token: string, params?: Record<string, string>): Promise<T> {
  // The token goes in a header, never in the URL, so it cannot end up in logs.
  const init = params ? form(params) : {};
  const res = await call(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
  const body = (await res.json()) as T & IgError;
  if (!res.ok || body.error) {
    const e = body.error;
    if (e?.code === 190) throw new NeedsReconnect("Instagram login expired");
    if (e?.code === 10 || (e?.code && e.code >= 200 && e.code < 300))
      throw new MissingPermission(e.error_user_msg || e.message || `code ${e.code}`);
    if (e?.is_transient || [1, 2, 4, 17, 32, 613].includes(e?.code ?? 0)) throw new Error("Instagram is busy");
    throw new PlatformRejected(e?.error_user_msg || e?.message || `Instagram refused the request (${res.status})`);
  }
  return body;
}

export const instagram: Connector = {
  platform: "instagram",
  configured: () => !!(process.env.META_APP_ID && process.env.META_APP_SECRET && process.env.META_CONFIG_ID),

  // The permissions are part of the configuration at Meta, so no scope is sent.
  authorizeUrl: ({ state, redirectUri }) =>
    "https://www.facebook.com/dialog/oauth?" +
    new URLSearchParams({
      client_id: env("META_APP_ID"), config_id: env("META_CONFIG_ID"), redirect_uri: redirectUri,
      response_type: "code", prompt: "login", state,
    }),

  async exchange({ code, redirectUri }) {
    const res = await call(`${graph()}/oauth/access_token?` + new URLSearchParams({
      client_id: env("META_APP_ID"), client_secret: env("META_APP_SECRET"), redirect_uri: redirectUri, code,
    }));
    const t = (await res.json()) as { access_token?: string; expires_in?: number } & IgError;
    if (!t.access_token) {
      console.error("instagram login refused", t.error?.code, t.error?.message);
      throw new PlatformRejected("Instagram did not accept the login");
    }
    const shared = await ig<{ data?: { id: string; username?: string }[] }>(
      `${graph()}/me/assigned_instagram_accounts?fields=id,username&limit=25`, t.access_token);
    if (!shared.data?.length)
      throw new PlatformRejected("No Instagram account was shared. Connect again and select your creator or business account.");
    return {
      tokens: { access: t.access_token, refresh: null, expiresAt: inSeconds(t.expires_in || NEVER) },
      identities: shared.data.map((a) => ({ externalId: String(a.id), username: a.username ?? null, displayName: null, avatarUrl: null })),
    };
  },

  // There is nothing to renew: once it has expired, the user connects again.
  refreshMargin: 0,
  async refresh() {
    throw new NeedsReconnect("Instagram login expired");
  },

  async publish({ token, externalId, username, caption, settings, video, cover, step, save }) {
    const { shareToFeed } = instagramSettings.parse(settings);
    const profile = username ? `https://www.instagram.com/${username}/` : null;

    if (!step.containerId) {
      // A container is only a draft on Instagram's side; making a second one after a crash is harmless.
      const c = await ig<{ id: string }>(`${graph()}/${externalId}/media`, token, {
        media_type: "REELS", video_url: await video.publicUrl(), caption, share_to_feed: String(shareToFeed),
        ...(cover && (cover.ms === null ? { cover_url: await cover.publicUrl() } : { thumb_offset: String(cover.ms) })),
      });
      return { kind: "wait", step: { containerId: c.id }, seconds: 45 };
    }

    const s = await ig<{ status_code: string; status?: string }>(
      `${graph()}/${step.containerId}?fields=status_code,status`, token);
    if (s.status_code === "PUBLISHED") return { kind: "done", externalId: null, url: profile };
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED")
      throw new PlatformRejected(`Instagram could not process the video. ${s.status ?? ""}`.trim());
    if (s.status_code !== "FINISHED") return { kind: "wait", step, seconds: 45 };

    // A container can be published only once. After an unclear answer, the check above sees PUBLISHED.
    await save({ ...step, publishSent: true });
    const m = await ig<{ id: string }>(`${graph()}/${externalId}/media_publish`, token,
      { creation_id: String(step.containerId) });
    const link = await ig<{ permalink?: string }>(`${graph()}/${m.id}?fields=permalink`, token).catch(() => null);
    return { kind: "done", externalId: m.id, url: link?.permalink ?? profile };
  },
};

// ---- comments and private messages, for Auto DM
export type IgMedia = { id: string; comments_count?: number; caption?: string; thumbnail_url?: string; media_url?: string; media_type?: string; timestamp?: string };
export type IgComment = { id: string; text?: string; timestamp: string; username?: string; from?: { id?: string; username?: string } };

export const recentMedia = async (token: string, igId: string, fields: string, limit: number) =>
  (await ig<{ data?: IgMedia[] }>(`${graph()}/${igId}/media?fields=${fields}&limit=${limit}`, token)).data ?? [];
export const oneMedia = (token: string, mediaId: string) => ig<IgMedia>(`${graph()}/${mediaId}?fields=id,comments_count`, token);

/** Newest first. Pass the returned `next` to read further back. */
export async function commentsOf(token: string, mediaId: string, after?: string) {
  const r = await ig<{ data?: IgComment[]; paging?: { cursors?: { after?: string }; next?: string } }>(
    `${graph()}/${mediaId}/comments?` + new URLSearchParams({ fields: "id,text,timestamp,username,from", limit: "50", ...(after && { after }) }), token);
  return { comments: r.data ?? [], next: r.paging?.next ? r.paging.cursors?.after : undefined };
}
/** Meta allows one private message per comment, within 7 days of it. */
export const messageCommenter = (token: string, igId: string, commentId: string, text: string) =>
  ig(`${graph()}/${igId}/messages`, token, { recipient: JSON.stringify({ comment_id: commentId }), message: JSON.stringify({ text }) });
export const answerComment = (token: string, commentId: string, message: string) =>
  ig(`${graph()}/${commentId}/replies`, token, { message });
