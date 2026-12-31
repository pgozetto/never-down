import "server-only";
import { Pool, types, type QueryResultRow } from "pg";
import { env } from "./env";

// Timestamps as exact ISO text, because a JavaScript Date would drop microseconds.
// Set per query, never globally: the login library shares this pool and needs real Dates.
const exact = {
  getTypeParser: ((oid: number, format?: "text") => (oid === 1184
    ? (v: string) => v.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00")
    : types.getTypeParser(oid, format))) as typeof types.getTypeParser,
};

const store = globalThis as { neverDownPool?: Pool };
export function pool(): Pool {
  return (store.neverDownPool ??= new Pool({ connectionString: env("DATABASE_URL"), max: 8, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 15_000 })
    .on("error", (e) => console.error("database connection lost", e.message)));
}

/** Full access. Every query on user data made with this must filter by user_id. */
export async function sql<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await pool().query<T>({ text, values: params, types: exact })).rows;
}

/** Reads as one user: the database itself hides everybody else's rows and all secrets. */
export async function readAs<T extends QueryResultRow>(userId: string, text: string, params: unknown[] = []): Promise<T[]> {
  const c = await pool().connect();
  try {
    await c.query("begin read only");
    await c.query("set local role never_down_reader");
    await c.query("select set_config('app.user_id', $1, true)", [userId]);
    const { rows } = await c.query<T>({ text, values: params, types: exact });
    await c.query("commit");
    c.release();
    return rows;
  } catch (e) {
    // Never return a connection to the pool while its role may still be switched.
    await c.query("rollback").then(() => c.release(), () => c.release(true));
    throw e;
  }
}

export const audit = (userId: string, action: string, detail: object = {}) =>
  sql("insert into audit_log (user_id, action, detail) values ($1, $2, $3)", [userId, action, detail]);

/** True while fewer than `max` tries were made for this key in the time window. Counted in the database, so it holds across servers. */
export async function allow(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const [r] = await sql<{ hits: number }>(
    `insert into rate_limits as r (key, hits, resets_at) values ($1, 1, now() + make_interval(secs => $2))
     on conflict (key) do update set
       hits = case when r.resets_at < now() then 1 else r.hits + 1 end,
       resets_at = case when r.resets_at < now() then excluded.resets_at else r.resets_at end
     returning hits`, [key, windowSeconds]);
  return r.hits <= max;
}
