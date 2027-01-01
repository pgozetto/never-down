import "server-only";
import { env } from "../env";
import { youtubeSettings } from "../schema";
import { call, form, inSeconds, NeedsReconnect, PlatformRejected, type Connector, type Outcome, type PublishContext, type Tokens } from "./types";

const CHUNK = 8 * 1024 * 1024; // must be a multiple of 256 KB
const TOKEN_URL = "https://oauth2.googleapis.com/token";

async function reject(res: Response): Promise<never> {
  const b = (await res.json().catch(() => ({}))) as { error?: { message?: string; errors?: { reason?: string }[] } };
  const reason = b.error?.errors?.[0]?.reason ?? "";
  if (res.status === 401 || reason === "authError") throw new NeedsReconnect("YouTube login expired");
  if (reason === "quotaExceeded") throw new PlatformRejected("The daily YouTube upload limit for this app was reached");
  if (reason === "uploadLimitExceeded") throw new PlatformRejected("This channel reached YouTube's upload limit");
  if (reason === "youtubeSignupRequired") throw new PlatformRejected("This Google account has no YouTube channel");
  if (/rateLimit/i.test(reason)) throw new Error("YouTube is busy");
  throw new PlatformRejected(b.error?.message ?? `YouTube refused the request (${res.status})`);
}

const THUMBNAIL_TRIES = 4;

/** The video is up. Sets its thumbnail, and never lets a thumbnail problem make the post look failed. */
async function finish(id: string, auth: Record<string, string>, { cover, step }: Pick<PublishContext, "cover" | "step">): Promise<Outcome> {
  const posted = { kind: "done", externalId: id, url: `https://www.youtube.com/watch?v=${id}` } as const;
  if (!cover) return posted;
  const tries = Number(step.thumbnailTries ?? 0) + 1;
  try {
    const res = await call(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?uploadType=media&videoId=${encodeURIComponent(id)}`,
      { method: "POST", headers: { ...auth, "Content-Type": "image/jpeg" }, body: await cover.read() });
    if (res.ok) return posted;
    if (res.status === 403)
      return { ...posted, note: "The video is posted, but YouTube refused the thumbnail. Verify your phone at youtube.com/verify, then add it in YouTube Studio." };
    console.error("thumbnail refused", res.status);
  } catch (e) {
    console.error("thumbnail failed", e instanceof Error ? e.message : "unknown");
  }
  if (tries < THUMBNAIL_TRIES) return { kind: "wait", step: { ...step, thumbnailTries: tries }, seconds: 60 };
  return { ...posted, note: "The video is posted, but its thumbnail could not be set. You can add it in YouTube Studio." };
}

const nextByte = (res: Response) => {
  const m = /-(\d+)$/.exec(res.headers.get("range") ?? "");
  return m ? Number(m[1]) + 1 : 0;
};

export const youtube: Connector = {
  platform: "youtube",
  configured: () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),

  authorizeUrl: ({ state, challenge, redirectUri }) =>
    "https://accounts.google.com/o/oauth2/v2/auth?" +
    new URLSearchParams({
      client_id: env("GOOGLE_CLIENT_ID"), redirect_uri: redirectUri, response_type: "code",
      scope: "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly",
      access_type: "offline", prompt: "consent select_account", state, code_challenge: challenge, code_challenge_method: "S256",
    }),

  async exchange({ code, verifier, redirectUri }) {
    const res = await call(TOKEN_URL, form({
      client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_SECRET"),
      grant_type: "authorization_code", redirect_uri: redirectUri, code, code_verifier: verifier,
    }));
    const t = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string };
    if (!t.access_token || !t.refresh_token) throw new PlatformRejected("Google did not accept the login");
    if (!t.scope?.includes("youtube.upload")) throw new PlatformRejected("Tick the YouTube upload permission when Google asks");
    const ch = await call("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
      { headers: { Authorization: `Bearer ${t.access_token}` } });
    if (!ch.ok) await reject(ch);
    const c = ((await ch.json()) as {
      items?: { id: string; snippet: { title: string; customUrl?: string; thumbnails?: { default?: { url: string } } } }[] }).items?.[0];
    if (!c) throw new PlatformRejected("This Google account has no YouTube channel");
    return {
      tokens: { access: t.access_token, refresh: t.refresh_token, expiresAt: inSeconds(t.expires_in ?? 3600) },
      identities: [{
        externalId: c.id, username: c.snippet.customUrl?.replace(/^@/, "") ?? null,
        displayName: c.snippet.title, avatarUrl: c.snippet.thumbnails?.default?.url ?? null,
      }],
    };
  },

  refreshMargin: 10 * 60,
  async refresh(t): Promise<Tokens> {
    if (!t.refresh) throw new NeedsReconnect("YouTube login expired");
    const res = await call(TOKEN_URL, form({
      client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_SECRET"),
      grant_type: "refresh_token", refresh_token: t.refresh,
    }));
    const b = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string };
    if (b.error === "invalid_grant") throw new NeedsReconnect("YouTube login expired");
    if (!b.access_token) throw new Error("Google did not renew the login");
    return { access: b.access_token, refresh: b.refresh_token ?? t.refresh, expiresAt: inSeconds(b.expires_in ?? 3600) };
  },
  async revoke(t) {
    await call("https://oauth2.googleapis.com/revoke", form({ token: t.refresh ?? t.access }));
  },

  async publish({ token, caption, settings, video, cover, step, save, timeLeft }) {
    const s = youtubeSettings.parse(settings);
    const auth = { Authorization: `Bearer ${token}` };
    let offset = 0;
    const uploaded = async (res: Response) => {
      const { id } = (await res.json()) as { id: string };
      await save((step = { ...step, videoId: id })); // from here a restart continues with the thumbnail
      return finish(id, auth, { cover, step });
    };
    if (step.videoId) return finish(String(step.videoId), auth, { cover, step });

    if (step.session) {
      // Ask YouTube what it already has. If the upload had finished, this returns the video itself.
      const q = await call(String(step.session),
        { method: "PUT", headers: { ...auth, "Content-Range": `bytes */${video.size}` } });
      if (q.status === 200 || q.status === 201) return uploaded(q);
      if (q.status === 308) offset = nextByte(q);
      else if (q.status === 404 || q.status === 410) {
        if (step.lastChunkSent)
          return { kind: "review", message: "YouTube never confirmed the upload. Check your channel before posting again." };
        step = {};
      } else await reject(q);
    }

    if (!step.session) {
      const res = await call(
        "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
          method: "POST",
          headers: {
            ...auth, "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Length": String(video.size), "X-Upload-Content-Type": video.mime,
          },
          body: JSON.stringify({
            snippet: { title: s.title, description: caption, categoryId: "17" }, // 17 = Sports
            status: { privacyStatus: s.privacy, selfDeclaredMadeForKids: s.madeForKids, containsSyntheticMedia: s.aiGenerated },
          }),
        });
      if (!res.ok) await reject(res);
      const session = res.headers.get("location");
      if (!session?.startsWith("https://")) throw new Error("YouTube did not open an upload");
      await save((step = { session }));
    }

    while (offset < video.size) {
      if (timeLeft() < 75_000) return { kind: "wait", step, seconds: 0 };
      const end = Math.min(offset + CHUNK, video.size) - 1;
      const body = await video.read(offset, end);
      if (end === video.size - 1 && !step.lastChunkSent) await save((step = { ...step, lastChunkSent: true }));
      const res = await call(String(step.session), {
        method: "PUT", body, headers: { ...auth, "Content-Type": video.mime, "Content-Range": `bytes ${offset}-${end}/${video.size}` },
      }, 70_000);
      if (res.status === 200 || res.status === 201) return uploaded(res);
      if (res.status !== 308) await reject(res);
      const next = nextByte(res);
      if (next <= offset) throw new Error("YouTube upload is not advancing");
      offset = next;
    }
    return { kind: "wait", step, seconds: 30 };
  },
};
