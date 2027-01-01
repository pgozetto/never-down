import type { Platform } from "../schema";

export type Tokens = { access: string; refresh: string | null; expiresAt: Date };
export type Identity = { externalId: string; username: string | null; displayName: string | null; avatarUrl: string | null };

/** Saved between runs so that a crash resumes where it stopped instead of starting over. */
export type Step = Record<string, string | number | boolean | undefined>;

export type VideoSource = {
  size: number;
  mime: string;
  /** Short-lived link that the platform itself can download. */
  publicUrl: () => Promise<string>;
  /** Bytes from start to end, both included. */
  read: (start: number, end: number) => Promise<Uint8Array<ArrayBuffer>>;
};

/** The chosen thumbnail: always a JPEG, and `ms` too when it is a moment of the video. */
export type Cover = { ms: number | null; publicUrl: () => Promise<string>; read: () => Promise<Uint8Array<ArrayBuffer>> };

export type PublishContext = {
  token: string; mode: "auto" | "draft"; externalId: string; username: string | null;
  caption: string; settings: unknown; video: VideoSource; cover: Cover | null; step: Step;
  save: (step: Step) => Promise<void>;
  timeLeft: () => number;
};

export type Outcome =
  | { kind: "wait"; step: Step; seconds: number }
  | { kind: "done"; externalId: string | null; url: string | null; /** Posted, but something small went wrong. */ note?: string }
  /** Delivered, and the user must finish it in the platform's own app. */
  | { kind: "handoff" }
  /** The platform may or may not have posted it. Never retried automatically. */
  | { kind: "review"; message: string };

/** The platform refused: trying again unchanged will not help. */
export class PlatformRejected extends Error {}
/** The login is no longer valid: the user must connect again. */
export class NeedsReconnect extends Error {}

export type Connector = {
  platform: Platform;
  configured: () => boolean;
  authorizeUrl: (a: { state: string; challenge: string; redirectUri: string }) => string;
  exchange: (a: { code: string; verifier: string; redirectUri: string }) => Promise<{ tokens: Tokens; identities: Identity[] }>; // one login can cover several accounts
  /** How a newly connected account posts. */
  mode?: () => "auto" | "draft";
  /** Refresh once fewer than this many seconds are left. */
  refreshMargin: number;
  refresh: (t: Tokens) => Promise<Tokens>;
  revoke?: (t: Tokens) => Promise<void>;
  publish: (c: PublishContext) => Promise<Outcome>;
};

export const inSeconds = (s: number) => new Date(Date.now() + s * 1000);

/** fetch with a timeout. Network failures and 5xx/429 throw plain errors, which the worker retries. */
export async function call(url: string, init: RequestInit = {}, timeoutMs = 30_000): Promise<Response> {
  const res = await fetch(url, { redirect: "manual", ...init, signal: AbortSignal.timeout(timeoutMs) });
  if (res.status === 429 || res.status >= 500) throw new Error(`Temporary platform error (${res.status})`);
  return res;
}

export const form = (o: Record<string, string>): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(o).toString(),
});
