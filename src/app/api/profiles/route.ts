import { z } from "zod";
import { sql } from "@/lib/db";
import { api, UserError } from "@/lib/session";

const name = z.string().trim().min(1, "Write a name for the profile").max(40, "The name can have up to 40 characters");

/** Puts one account in a profile, or takes it out with null. */
export const PUT = api(async (req, s) => {
  const b = z.object({ accountId: z.uuid(), profile: name.nullable() }).parse(await req.json());
  const rows = await sql("update social_accounts set profile = $3 where id = $1 and user_id = $2 and mode <> 'reminder' returning id", [b.accountId, s.userId, b.profile]);
  if (!rows.length) throw new UserError("Account not found", 404);
});

/** Renames a profile on all its accounts. */
export const PATCH = api(async (req, s) => {
  const b = z.object({ from: z.string(), to: name }).parse(await req.json());
  await sql("update social_accounts set profile = $3 where user_id = $1 and profile = $2", [s.userId, b.from, b.to]);
});
