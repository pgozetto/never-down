import "server-only";
import { sql } from "./db";
import { connectors } from "./platforms";
import { alertUser } from "./push";
import { NeedsReconnect, PlatformRejected, type Step, type VideoSource } from "./platforms/types";
import { PLATFORM_NAME, type AccountRow, type Platform } from "./schema";
import { downloadLink, readFile } from "./storage";
import { cleanVideos } from "./cleanup";
import { cleanDms } from "./dm";
import { cleanApps } from "./apps";
import { freshToken } from "./tokens";
import { planWake } from "./wake";

type Job = { target_id: string; lease_token: string; step: Step; attempts: number; started_at: string | null };
type Target = {
  id: string; platform: Platform; caption: string; settings: unknown; scheduled_at: string; account_id: string;
  external_id: string; username: string | null; account_status: string; path: string; size_bytes: string; mime: string;
  cover_path: string | null; cover_ms: number | null; user_id: string; mode: AccountRow["mode"]; title: string;
};

export const RUN_MS = 240_000; // the route may run 300 s; the lease outlasts both
const LEASE_SECONDS = 420;
const MAX_ATTEMPTS = 6;
const TOO_LATE_MS = 6 * 3_600_000;
const GIVE_UP_MS = 6 * 3_600_000;

class LostLease extends Error {}

export function videoSource(v: { path: string; size_bytes: string; mime: string }): VideoSource {
  let url: string | null = null;
  return {
    size: Number(v.size_bytes),
    mime: v.mime,
    publicUrl: () => downloadLink(v.path, 2 * 3600),
    async read(start, end) {
      url ??= await downloadLink(v.path, 3600);
      const res = await fetch(url, { headers: { Range: `bytes=${start}-${end}` }, signal: AbortSignal.timeout(60_000) });
      if (res.status === 404) throw new PlatformRejected("The video file is missing");
      if (res.status !== 206 && !(res.status === 200 && start === 0 && end === Number(v.size_bytes) - 1))
        throw new Error(`Could not read the video (${res.status})`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length !== end - start + 1) throw new Error("The video was read incompletely");
      return bytes;
    },
  };
}

async function runJob(job: Job, deadline: number) {
  let step = job.step;
  const settle = async (status: "publishing" | "ready" | "published" | "failed" | "needs_review",
    o: { seconds?: number; progress?: boolean; error?: string; externalId?: string | null; url?: string | null } = {}) => {
    await sql("select settle_job($1, $2, $3, $4, $5, $6, $7, $8, $9)", [
      job.target_id, job.lease_token, status, step, new Date(Date.now() + (o.seconds ?? 0) * 1000).toISOString(),
      o.progress ?? false, o.error?.slice(0, 500) ?? null, o.externalId ?? null, o.url ?? null]);
    return status;
  };
  /** Once the platform may already have the post, "failed" would invite a duplicate. */
  const maybePosted = () => !!(step.lastChunkSent || step.publishSent);

  try {
    const [t] = await sql<Target>(
      `select t.id, t.platform, t.caption, t.settings, t.scheduled_at, t.account_id, a.external_id, a.username,
         a.status as account_status, a.mode, t.user_id, p.title, v.path, v.size_bytes, v.mime,
         v.cover_path, v.cover_ms
       from post_targets t join social_accounts a on a.id = t.account_id
         join posts p on p.id = t.post_id join videos v on v.id = p.video_id
       where t.id = $1`, [job.target_id]);
    if (!t) return "gone";

    const handOver = async (title: string) => {
      const sent = await alertUser(t.user_id, { title, body: t.title, path: `/post/${t.id}`, tag: t.id });
      return await settle("ready", { error: sent ? undefined : "No alert was sent, because no phone has alerts turned on or it could not be reached." });
    };
    if (t.mode === "reminder") return await handOver(`Time to post on ${PLATFORM_NAME[t.platform]}`);
    if (!job.started_at && Date.parse(t.scheduled_at) < Date.now() - TOO_LATE_MS)
      return await settle("failed", { error: "Missed: the scheduler was offline at the planned time. You can still post it now." });
    if (job.attempts > MAX_ATTEMPTS || (job.started_at && Date.parse(job.started_at) < Date.now() - GIVE_UP_MS))
      return await settle(maybePosted() ? "needs_review" : "failed", {
        error: maybePosted() ? "No confirmation from the platform. Check your profile before posting again."
          : "Gave up after several tries. You can try again." });
    if (t.account_status !== "active") throw new NeedsReconnect("Account needs to be connected again");

    const outcome = await connectors[t.platform].publish({
      token: await freshToken(t.account_id, t.platform),
      mode: t.mode, externalId: t.external_id, username: t.username,
      caption: t.caption, settings: t.settings, video: videoSource(t), step,
      cover: t.cover_path ? { ms: t.cover_ms, publicUrl: () => downloadLink(t.cover_path!, 2 * 3600), read: () => readFile(t.cover_path!) } : null,
      timeLeft: () => deadline - Date.now(),
      save: async (s) => {
        const [r] = await sql<{ ok: boolean }>("select save_job($1, $2, $3) as ok", [job.target_id, job.lease_token, s]);
        if (!r.ok) throw new LostLease();
        step = s;
      },
    });
    if (outcome.kind === "wait") {
      step = outcome.step;
      return await settle("publishing", { seconds: outcome.seconds, progress: true });
    }
    if (outcome.kind === "handoff") return await handOver(`Finish your post in ${PLATFORM_NAME[t.platform]}`);
    if (outcome.kind === "review") return await settle("needs_review", { error: outcome.message });
    return await settle("published", { externalId: outcome.externalId, url: outcome.url, error: outcome.note });
  } catch (e) {
    if (e instanceof LostLease) return "lost";
    if (e instanceof NeedsReconnect) {
      return await settle(maybePosted() ? "needs_review" : "failed",
        { error: "The account login expired. Connect it again, then retry." });
    }
    if (e instanceof PlatformRejected) return await settle("failed", { error: e.message });
    console.error("publish retry", job.target_id, e instanceof Error ? e.message : "unknown");
    return await settle("publishing", { seconds: Math.min(60 * 2 ** (job.attempts - 1), 1800), error: "Temporary problem, trying again soon" });
  }
}

/** Marks Instagram logins that ran out, so the Accounts page asks to connect again before the next post is due. */
async function checkExpired() {
  const due = await sql<{ account_id: string }>(
    `select k.account_id from account_tokens k join social_accounts a on a.id = k.account_id
     where a.platform = 'instagram' and a.status = 'active' and k.access_expires_at < now() limit 5`);
  for (const r of due)
    await freshToken(r.account_id, "instagram").catch(() => {});
}

export async function tick(limit = 4) {
  const deadline = Date.now() + RUN_MS;
  const jobs = await sql<Job>("select * from claim_jobs($1, $2)", [limit, LEASE_SECONDS]);
  const results = await Promise.allSettled(jobs.map((j) => runJob(j, deadline)));
  await checkExpired();
  await cleanVideos();
  await cleanDms();
  await cleanApps();
  await sql("delete from rate_limits where resets_at < now() - interval '1 day'");
  await planWake();
  return results.map((r) => (r.status === "fulfilled" ? r.value : "error"));
}
