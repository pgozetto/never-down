import "server-only";
import { env } from "../env";
import { instagramSettings } from "../schema";
import { call, form, inSeconds, NeedsReconnect, PlatformRejected, type Connector } from "./types";

const graph = () => `https://graph.instagram.com/${process.env.INSTAGRAM_API_VERSION || "v26.0"}`;

type IgError = { error?: { message?: string; code?: number; error_user_msg?: string; is_transient?: boolean } };

async function ig<T>(url: string, token: string, params?: Record<string, string>): Promise<T> {
  // The token goes in a header, never in the URL, so it cannot end up in logs.
  const init = params ? form(params) : {};
  const res = await call(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
  const body = (await res.json()) as T & IgError;
  if (!res.ok || body.error) {
    const e = body.error;
    if (e?.code === 190) throw new NeedsReconnect("Instagram login expired");
    if (e?.is_transient || [1, 2, 4, 17, 32, 613].includes(e?.code ?? 0)) throw new Error("Instagram is busy");
    throw new PlatformRejected(e?.error_user_msg || e?.message || `Instagram refused the request (${res.status})`);
  }
  return body;
}

export const instagram: Connector = {
  platform: "instagram",
  configured: () => !!(process.env.INSTAGRAM_APP_ID && process.env.INSTAGRAM_APP_SECRET),

  authorizeUrl: ({ state, redirectUri }) =>
    "https://www.instagram.com/oauth/authorize?" +
    new URLSearchParams({
      client_id: env("INSTAGRAM_APP_ID"), redirect_uri: redirectUri, response_type: "code",
      scope: "instagram_business_basic,instagram_business_content_publish", state,
    }),

  async exchange({ code, redirectUri }) {
    const res = await call("https://api.instagram.com/oauth/access_token", form({
      client_id: env("INSTAGRAM_APP_ID"), client_secret: env("INSTAGRAM_APP_SECRET"),
      grant_type: "authorization_code", redirect_uri: redirectUri, code,
    }));
    const short = (await res.json()) as { access_token?: string; permissions?: string | string[] };
    if (!short.access_token) throw new PlatformRejected("Instagram did not accept the login");
    if (short.permissions && !String(short.permissions).includes("instagram_business_content_publish"))
      throw new PlatformRejected("Allow content publishing when Instagram asks");
    const long = await call("https://graph.instagram.com/access_token?" + new URLSearchParams({
      grant_type: "ig_exchange_token", client_secret: env("INSTAGRAM_APP_SECRET"), access_token: short.access_token,
    }));
    const t = (await long.json()) as { access_token?: string; expires_in?: number };
    if (!t.access_token) throw new PlatformRejected("Instagram did not return a long-term login");
    const me = await ig<{ user_id: string | number; username?: string; name?: string; profile_picture_url?: string }>(
      `${graph()}/me?fields=user_id,username,name,profile_picture_url`, t.access_token);
    return {
      tokens: { access: t.access_token, refresh: null, expiresAt: inSeconds(t.expires_in ?? 59 * 86_400) },
      identity: {
        externalId: String(me.user_id), username: me.username ?? null,
        displayName: me.name ?? null, avatarUrl: me.profile_picture_url ?? null,
      },
    };
  },

  // Lasts 60 days and can only be renewed while still valid, so renew two weeks early.
  refreshMargin: 14 * 86_400,
  async refresh(t) {
    const res = await call("https://graph.instagram.com/refresh_access_token?" +
      new URLSearchParams({ grant_type: "ig_refresh_token", access_token: t.access }));
    const b = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!b.access_token) {
      if (t.expiresAt.getTime() > Date.now()) return t; // still usable; try again later
      throw new NeedsReconnect("Instagram login expired");
    }
    return { access: b.access_token, refresh: null, expiresAt: inSeconds(b.expires_in ?? 59 * 86_400) };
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
