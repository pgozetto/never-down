import { z } from "zod";
import { bytes, plain } from "./words";

export const PLATFORMS = ["instagram", "tiktok", "youtube"] as const;
export type Platform = (typeof PLATFORMS)[number];
export const PLATFORM_NAME: Record<Platform, string> = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube" };
export const CAPTION_LIMIT: Record<Platform, number> = { instagram: 2200, tiktok: 2200, youtube: 5000 };
export const MAX_VIDEO_BYTES = 4 * 1024 ** 3;
const MAX_INSTAGRAM_BYTES = 300_000_000; // Meta's limit for Reels
export type Measured = { seconds: number | null; bytes: number; width?: number; height?: number };
/** Long videos go to YouTube only: anything over 15 minutes, or a horizontal video over 3 minutes. */
export const isLong = (v: Measured) => (v.seconds ?? 0) > 900 || ((v.seconds ?? 0) > 180 && (v.width ?? 0) > (v.height ?? 0));
/** Why this video cannot go to a platform, or null. */
export const notFor = (platform: Platform, v: Measured, byHand = false) =>
  platform === "youtube" ? null : isLong(v) ? "Long videos go to YouTube only"
    : platform === "instagram" && !byHand && v.bytes > MAX_INSTAGRAM_BYTES ? "Instagram accepts videos up to 300 MB" : null;
export const MAX_COVER_BYTES = 2_000_000; // the limit in YouTube's documentation

export const TIKTOK_PRIVACY = ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "SELF_ONLY"] as const;

export const instagramSettings = z.object({ shareToFeed: z.boolean() });

export const tiktokSettings = z
  .object({
    privacy: z.enum(TIKTOK_PRIVACY, { error: "Choose who can view the TikTok video" }),
    comment: z.boolean(),
    duet: z.boolean(),
    stitch: z.boolean(),
    ownBrand: z.boolean(),
    paidPartnership: z.boolean(),
    aiGenerated: z.boolean(),
    consent: z.literal(true, { error: "Accept TikTok's music terms to post there" }),
  })
  .refine((s) => !(s.paidPartnership && s.privacy === "SELF_ONLY"), "A paid partnership cannot be private on TikTok");

/** A draft carries no choices: they are made in TikTok. */
const tiktokDraftSettings = z.strictObject({ draft: z.literal(true) });

export const youtubeSettings = z.object({
  title: z.string().trim().min(1, "Add a YouTube title").max(100, "The YouTube title can have up to 100 characters")
    .regex(/^[^<>]*$/, "The YouTube title cannot contain < or >"),
  privacy: z.enum(["public", "unlisted", "private"], { error: "Choose who can view the YouTube video" }),
  madeForKids: z.boolean({ error: "Say whether the YouTube video is made for kids" }),
  aiGenerated: z.boolean(),
});

const base = { accountId: z.uuid(), scheduledAt: z.iso.datetime({ offset: true }) };
const caption = (p: Platform) =>
  z.string().max(CAPTION_LIMIT[p], `The ${PLATFORM_NAME[p]} text can have up to ${CAPTION_LIMIT[p]} characters`);

export const targetSchema = z.discriminatedUnion("platform", [
  z.object({ ...base, platform: z.literal("instagram"), caption: caption("instagram"), settings: instagramSettings }),
  z.object({ ...base, platform: z.literal("tiktok"), caption: caption("tiktok"), settings: z.union([tiktokDraftSettings, tiktokSettings]) }),
  z.object({
    ...base, platform: z.literal("youtube"), settings: youtubeSettings,
    caption: caption("youtube")
      .regex(/^[^<>]*$/, "The YouTube description cannot contain < or >")
      .refine((s) => new TextEncoder().encode(s).length <= 5000, "The YouTube description is too long"),
  }),
]);

const reminder = <P extends Platform>(p: P) => z.object({
  platform: z.literal(p), scheduledAt: base.scheduledAt, caption: caption(p), title: z.string().trim().max(100).default("") });
/** No login on the platform: the user is alerted at the planned time and posts the video themselves. */
export const reminderSchema = z.discriminatedUnion("platform", [reminder("instagram"), reminder("tiktok"), reminder("youtube")]);

export const postSchema = z.object({
  videoId: z.uuid(),
  title: z.string().trim().min(1, "Give the post a name").max(120),
  targets: z.array(targetSchema).max(20).default([]),
  reminders: z.array(reminderSchema).max(PLATFORMS.length).default([]),
}).refine((p) => p.targets.length + p.reminders.length > 0, "Choose where to post");

/** Allows "now" (with a little clock drift) up to one year ahead. */
export function scheduleProblem(iso: string, now = Date.now()): string | null {
  const t = Date.parse(iso);
  if (t < now - 5 * 60_000) return "That time has already passed";
  if (t > now + 366 * 86_400_000) return "You can schedule up to one year ahead";
  return null;
}

export const videoSchema = z.object({
  filename: z.string().min(1).max(255),
  mime: z.enum(["video/mp4", "video/quicktime"], { error: "Use an MP4 or MOV video" }),
  size: z.number().int().positive().max(MAX_VIDEO_BYTES, "The video can be up to 4 GB"),
  duration: z.number().positive().max(86_400).nullable(),
});

export type TargetRow = {
  id: string; post_id: string; account_id: string; platform: Platform; caption: string;
  scheduled_at: string; status: "scheduled" | "publishing" | "ready" | "published" | "failed" | "needs_review" | "cancelled";
  error: string | null; external_url: string | null;
  posts: { title: string }; social_accounts: { username: string | null; display_name: string | null; mode: AccountRow["mode"]; profile: string | null };
};
export type AccountRow = {
  id: string; platform: Platform; username: string | null; display_name: string | null; avatar_url: string | null;
  status: "active" | "needs_reconnect" | "disconnected"; mode: "auto" | "draft" | "reminder"; profile: string | null;
};
export const whoIs = (a: { username: string | null; display_name: string | null }) => (a.username ? `@${a.username}` : a.display_name ?? "");
export const profilesOf = (accounts: AccountRow[]) =>
  [...new Set(accounts.flatMap((a) => a.profile ?? []))].sort((a, b) => a.localeCompare(b));
/** Accounts per profile, then those without one, then the platforms that work by reminder. */
export function byProfile(accounts: AccountRow[]): { name: string | null; accounts: AccountRow[] }[] {
  const named = profilesOf(accounts).map((name) => ({ name: name as string | null, accounts: accounts.filter((a) => a.profile === name) }));
  const loose = accounts.filter((a) => !a.profile && a.mode !== "reminder");
  const alerts = accounts.filter((a) => !a.profile && a.mode === "reminder");
  // Headings help only when there is more than one group to tell apart.
  if (!named.length) return [{ name: null, accounts }];
  return [...named, { name: "Other accounts", accounts: loose }, { name: "By reminder", accounts: alerts }].filter((g) => g.accounts.length);
}

// ---- Auto DM
export type DmRule = {
  id: string; account_id: string; words: string[]; message: string; reply: string | null;
  media_id: string | null; media_label: string | null; active: boolean; problem: string | null; sent: number;
};
export type DmMessage = { id: string; rule_id: string; username: string | null; status: "waiting" | "sending" | "sent" | "failed"; error: string | null; created_at: string };
export const dmRuleSchema = z.object({
  accountId: z.uuid(),
  words: z.array(z.string().trim().max(40, "Each word can have up to 40 characters")
    .refine((w) => plain(w) !== "", "Each word needs at least one letter or number")).min(1, "Add at least one word").max(20, "You can use up to 20 words"),
  message: z.string().trim().min(1, "Write the message to send").refine((m) => bytes(m) <= 1000, "The message is too long"),
  reply: z.string().trim().max(300, "The public answer can have up to 300 characters").transform((r) => r || null).nullable(),
  mediaId: z.string().regex(/^\d{1,40}$/, "Choose a post from the list").nullable(),
  mediaLabel: z.string().trim().max(120).nullable(),
});
