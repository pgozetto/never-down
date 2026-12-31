// Applies db/migrations in order, each one once and all-or-nothing. Usage: DATABASE_URL_UNPOOLED=... npm run migrate
import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL_UNPOOLED to the direct (not pooled) Neon connection string");
const dir = new URL("../db/migrations/", import.meta.url);
const db = new pg.Client({ connectionString: url });
await db.connect();
try {
  await db.query("select pg_advisory_lock(727002)");
  await db.query("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
  const done = new Set((await db.query("select name from schema_migrations")).rows.map((r) => r.name));
  for (const name of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(name)) continue;
    await db.query("begin");
    await db.query(await readFile(new URL(name, dir), "utf8"));
    await db.query("insert into schema_migrations (name) values ($1)", [name]);
    await db.query("commit");
    console.log("applied", name);
  }
} finally {
  await db.end();
}
