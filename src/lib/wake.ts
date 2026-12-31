import "server-only";
import { pool } from "./db";
import { readNote, writeNote } from "./storage";

/*
 * The timer runs every minute, but Neon bills (and on the free plan, limits) the hours a database is awake.
 * So the time of the next job is kept in a small private file, and the database is left asleep until then.
 * Anything unclear (file missing, unreadable, over an hour old) means "check the database".
 */
const KEY = "system/next-run";
const MAX_SLEEP_MS = 3_600_000;

export async function nothingDue(): Promise<boolean> {
  const at = Number(await readNote(KEY).catch(() => null));
  return at > Date.now() && at <= Date.now() + MAX_SLEEP_MS;
}

/** The lock makes sure the last file written always reflects every committed job. */
export async function planWake() {
  const c = await pool().connect();
  let failed: Error | undefined;
  try {
    await c.query("begin");
    await c.query("select pg_advisory_xact_lock(727001)");
    const { rows } = await c.query<{ ms: string | null }>(
      "select extract(epoch from min(greatest(run_at, coalesce(lease_until, run_at)))) * 1000 as ms from publish_jobs");
    const latest = Date.now() + MAX_SLEEP_MS;
    await writeNote(KEY, String(Math.floor(Math.min(rows[0].ms === null ? latest : Number(rows[0].ms), latest))));
    await c.query("commit");
  } catch (e) {
    failed = e as Error;
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release(failed);
  }
}

/** Wraps every change to the schedule. If the second write fails, the timer simply keeps checking every minute. */
export async function changingSchedule<T>(change: () => Promise<T>): Promise<T> {
  await writeNote(KEY, "0");
  try {
    return await change();
  } finally {
    await planWake().catch((e: Error) => console.error("could not plan the next run", e.message));
  }
}
