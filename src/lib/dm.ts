import "server-only";
import { open } from "./crypto";
import { pool, sql } from "./db";
import { answerComment, commentsOf, messageCommenter, MissingPermission, oneMedia, recentMedia, type IgComment, type IgMedia } from "./platforms/instagram";
import { NeedsReconnect, PlatformRejected } from "./platforms/types";
import { readNote, writeNote } from "./storage";
import { hasWord } from "./words";

/*
 * Instagram sends instant comment notifications only to apps that passed Meta's review, so the comments are read once a minute.
 * As in wake.ts, the database must be able to sleep. Two small private files make that possible: PLAN holds the rules (and the
 * login, still encrypted), and SEEN holds how far each post was read. The database is used only when a word was found.
 */
const PLAN = "system/dm-plan";
const SEEN = "system/dm-seen";
const POSTS = 50; // "every post" means the newest 50
const PER_RUN = 10; // Instagram allows 750 of these messages an hour; this stays under it
const MAX_AGE_MS = 7 * 86_400_000 - 3_600_000;
const OVERLAP_MS = 120_000; // comments can show up slightly out of order
const PAUSE_MS = 10 * 60_000;

type PlanRule = { id: string; words: string[]; media: string | null; since: number };
type PlanAccount = { id: string; ig: string; username: string | null; token: string; rules: PlanRule[] };
type Mark = { count: number; at: number; ids: string[]; read: number };
type Seen = { posts: Record<string, Mark>; sendAt: Record<string, number>; pausedUntil: Record<string, number>; problem: Record<string, string> };
type Found = { rule: string; comment: string; person: string; username: string | null; at: string };

/** Call after every change to rules or logins. Also runs once an hour, in case a write failed. */
export async function planDms() {
  const c = await pool().connect();
  let failed: Error | undefined;
  try {
    await c.query("begin");
    await c.query("select pg_advisory_xact_lock(727003)"); // the last file written always matches the database
    const { rows } = await c.query<PlanAccount>(
      `select a.id, a.external_id as ig, a.username, k.access_enc as token,
         json_agg(json_build_object('id', r.id, 'words', r.words, 'media', r.media_id,
           'since', floor(extract(epoch from r.since) * 1000)) order by r.media_id nulls last, r.created_at) as rules
       from dm_rules r join social_accounts a on a.id = r.account_id join account_tokens k on k.account_id = a.id
       where r.active and a.status = 'active' and a.platform = 'instagram' group by a.id, k.access_enc`);
    await writeNote(PLAN, JSON.stringify(rows));
    await c.query("commit");
  } catch (e) {
    failed = e as Error;
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release(failed);
  }
}
/** After a login changed: try at once, even if the old login had a problem. */
export async function dmLoginChanged() {
  try {
    await sql("update dm_rules r set problem = null from social_accounts a where a.id = r.account_id and a.status = 'active' and r.problem is not null");
    await planDms();
    const seen = await readSeen();
    await writeNote(SEEN, JSON.stringify({ ...seen, pausedUntil: {}, problem: {} }));
  } catch (e) {
    console.error("auto dm plan failed", e instanceof Error ? e.message : "unknown");
  }
}

async function readSeen(): Promise<Seen> {
  // Without the file everything since each rule began is read again. The database still prevents a second message.
  const s = await readNote(SEEN).then((t) => JSON.parse(t) as Seen).catch(() => null);
  return { posts: s?.posts ?? {}, sendAt: s?.sendAt ?? {}, pausedUntil: s?.pausedUntil ?? {}, problem: s?.problem ?? {} };
}
const time = (c: IgComment) => Date.parse(c.timestamp.replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));

/** New comments with one of the words. Returns the new mark too, which is kept only once the matches are stored. */
async function readPost(a: PlanAccount, token: string, m: IgMedia, old: Mark | undefined, deadline: number) {
  const rules = a.rules.filter((r) => !r.media || r.media === m.id);
  const since = Math.min(...rules.map((r) => r.since));
  const from = Math.max(since, (old?.at ?? 0) - OVERLAP_MS);
  const fresh: IgComment[] = [];
  let after: string | undefined;
  let complete = false;
  do {
    const page = await commentsOf(token, m.id, after);
    fresh.push(...page.comments.filter((c) => time(c) >= from));
    after = page.next;
    complete = !after || page.comments.some((c) => time(c) < from);
  } while (!complete && Date.now() < deadline);

  const known = new Set(old?.ids);
  const found: Found[] = [];
  for (const c of fresh.reverse()) {
    const username = c.username ?? c.from?.username ?? null;
    if (known.has(c.id) || time(c) < Date.now() - MAX_AGE_MS) continue;
    if (username && username.toLowerCase() === a.username?.toLowerCase()) continue; // the account's own comments
    const rule = rules.find((r) => time(c) >= r.since && hasWord(c.text ?? "", r.words));
    if (rule) found.push({ rule: rule.id, comment: c.id, person: c.from?.id ?? username ?? c.id, username, at: new Date(time(c)).toISOString() });
  }
  const at = Math.max(old?.at ?? 0, ...fresh.map(time));
  const mark: Mark = { count: m.comments_count ?? -1, at, read: Date.now(),
    ids: fresh.filter((c) => time(c) >= at - OVERLAP_MS).map((c) => c.id) };
  return { found, mark: complete ? mark : old };
}

async function look(a: PlanAccount, token: string, seen: Seen, deadline: number) {
  const posts = await recentMedia(token, a.ig, "id,comments_count", POSTS);
  for (const id of new Set(a.rules.flatMap((r) => (r.media && !posts.some((p) => p.id === r.media) ? [r.media] : [])))) {
    try {
      posts.push(await oneMedia(token, id));
    } catch (e) {
      if (!(e instanceof PlatformRejected) || e instanceof MissingPermission) throw e; // otherwise the post was deleted
    }
  }
  for (const [i, m] of posts.entries()) {
    if (Date.now() > deadline) break;
    if (!a.rules.some((r) => !r.media || r.media === m.id)) continue;
    const key = `${a.id}:${m.id}`;
    const old = seen.posts[key];
    // The count can stay equal when one comment is deleted and another added, so the newest posts are also read now and then.
    if (old && old.count === m.comments_count && !(i < 5 && old.read < Date.now() - PAUSE_MS)) continue;
    const { found, mark } = await readPost(a, token, m, old, deadline);
    if (found.length) {
      seen.sendAt[a.id] = 0;
      // One message per comment, and at most one a day per person for the same rule.
      for (const f of found)
        await sql(
          `insert into dm_messages (user_id, rule_id, comment_id, person, username, commented_at)
           select r.user_id, r.id, $2, $3, $4, $5 from dm_rules r where r.id = $1 and r.active and not exists (
             select 1 from dm_messages d where d.rule_id = r.id and d.person = $3 and d.status <> 'failed' and d.created_at > now() - interval '1 day')
           on conflict (user_id, comment_id) do nothing`, [f.rule, f.comment, f.person, f.username, f.at]);
    }
    if (mark) seen.posts[key] = mark;
  }
  const current = new Set(posts.map((p) => `${a.id}:${p.id}`));
  for (const k of Object.keys(seen.posts)) if (k.startsWith(`${a.id}:`) && !current.has(k)) delete seen.posts[k];
}

type Due = { id: string; comment_id: string; attempts: number; message: string; reply: string | null };
async function deliver(a: PlanAccount, token: string) {
  await sql(
    `update dm_messages d set status = 'failed', error = 'Instagram allows a message only within 7 days of the comment' from dm_rules r
     where r.id = d.rule_id and r.account_id = $1 and d.status in ('waiting', 'sending') and d.commented_at < $2`,
    [a.id, new Date(Date.now() - MAX_AGE_MS).toISOString()]);
  // While a message is being sent, next_at is when another run may take it over after a crash.
  const due = await sql<Due>(
    `update dm_messages d set status = 'sending', attempts = d.attempts + 1, next_at = now() + interval '5 minutes'
     from (select d.id, r.message, r.reply from dm_messages d join dm_rules r on r.id = d.rule_id
       where r.account_id = $1 and r.active and d.status in ('waiting', 'sending') and d.next_at <= now()
       order by d.attempts, d.commented_at limit ${PER_RUN} for update of d skip locked) x
     where x.id = d.id returning d.id, d.comment_id, d.attempts, x.message, x.reply`, [a.id]);
  const back = (ids: string[], seconds: number) =>
    sql("update dm_messages set status = 'waiting', next_at = now() + make_interval(secs => $2) where id = any($1)", [ids, seconds]);
  for (const [i, d] of due.entries()) {
    try {
      await messageCommenter(token, a.ig, d.comment_id, d.message);
    } catch (e) {
      if (e instanceof MissingPermission || e instanceof NeedsReconnect) {
        await back(due.slice(i).map((x) => x.id), PAUSE_MS / 1000); // nothing is lost: they go out once it is fixed
        throw e;
      }
      if (e instanceof PlatformRejected || d.attempts >= 8)
        await sql("update dm_messages set status = 'failed', error = $2 where id = $1", [d.id, (e as Error).message.slice(0, 300)]);
      else await back([d.id], 60 * 2 ** (d.attempts - 1));
      continue;
    }
    await sql("update dm_messages set status = 'sent', error = null where id = $1", [d.id]);
    if (d.reply) await answerComment(token, d.comment_id, d.reply).catch((e: Error) => console.error("public answer failed", e.message));
  }
}

/** Runs every minute. */
export async function answerComments() {
  const plan = await readNote(PLAN).then((t) => JSON.parse(t) as PlanAccount[]).catch(() => []);
  if (!plan.length) return;
  const seen = await readSeen();
  const deadline = Date.now() + 40_000;
  for (const a of plan) {
    if ((seen.pausedUntil[a.id] ?? 0) > Date.now()) continue;
    let problem = "";
    try {
      const token = open(a.token, `${a.id}:access`);
      await look(a, token, seen, deadline);
      if ((seen.sendAt[a.id] ?? Infinity) <= Date.now()) {
        try {
          await deliver(a, token);
        } finally {
          const [n] = await sql<{ at: string | null }>(
            `select extract(epoch from min(d.next_at)) * 1000 as at from dm_messages d join dm_rules r on r.id = d.rule_id
             where r.account_id = $1 and r.active and d.status in ('waiting', 'sending')`, [a.id]);
          if (n.at === null) delete seen.sendAt[a.id];
          else seen.sendAt[a.id] = Number(n.at);
        }
      }
    } catch (e) {
      if (e instanceof NeedsReconnect) problem = "The Instagram login expired. Connect it again.";
      else if (e instanceof MissingPermission) problem = `Instagram refused: ${e.reason}`.slice(0, 400);
      else if (e instanceof PlatformRejected) problem = `Instagram refused: ${e.message}`.slice(0, 400);
      else console.error("auto dm retry", a.id, e instanceof Error ? e.message : "unknown");
      if (problem) seen.pausedUntil[a.id] = Date.now() + PAUSE_MS;
      else continue; // temporary: keep what is shown, and try again in a minute
    }
    if (problem !== (seen.problem[a.id] ?? "")) {
      await sql("update dm_rules set problem = $2 where account_id = $1", [a.id, problem || null]);
      if (problem) seen.problem[a.id] = problem;
      else delete seen.problem[a.id];
    }
  }
  await writeNote(SEEN, JSON.stringify(seen));
}

/** Hourly: who commented is not kept longer than needed. */
export async function cleanDms() {
  try {
    await sql("delete from dm_messages where created_at < now() - interval '90 days'");
    await planDms();
  } catch (e) {
    console.error("auto dm cleanup failed", e instanceof Error ? e.message : "unknown");
  }
}
