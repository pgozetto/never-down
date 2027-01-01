import { z } from "zod";
import { cleanVideos } from "@/lib/cleanup";
import { sql } from "@/lib/db";
import { dmLoginChanged } from "@/lib/dm";
import { connectors } from "@/lib/platforms";
import type { Platform } from "@/lib/schema";
import { api, UserError } from "@/lib/session";
import { readTokens } from "@/lib/tokens";

export const DELETE = api<{ id: string }>(async (_req, s, p) => {
  const id = z.uuid().parse(p.id);
  const [a] = await sql<{ platform: Platform }>("select platform from social_accounts where id = $1 and user_id = $2", [id, s.userId]);
  if (!a) throw new UserError("Account not found", 404);
  const tokens = await readTokens(id).catch(() => null);
  await sql("select disconnect_account($1, $2)", [s.userId, id]);
  await cleanVideos();
  if (a.platform === "instagram") await dmLoginChanged();
  // Also cancel the permission on the platform's side. Our copy is already gone either way.
  if (tokens) await connectors[a.platform].revoke?.(tokens).catch(() => console.error("revoke failed", a.platform));
});
