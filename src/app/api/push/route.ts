import { cookies } from "next/headers";
import { z } from "zod";
import { allow, audit, sql } from "@/lib/db";
import { alertUser, deviceSchema } from "@/lib/push";
import { api, cookieOptions, DEVICE_COOKIE, UserError } from "@/lib/session";

/** Turns alerts on for this device. */
export const POST = api(async (req, s) => {
  const d = deviceSchema.parse(await req.json());
  if (!(await allow(`push:${s.userId}`, 100, 3600))) throw new UserError("Too many tries. Wait an hour.", 429);
  const [r] = await sql<{ id: string; fresh: boolean }>(
    `insert into push_devices (user_id, endpoint, p256dh, auth) values ($1, $2, $3, $4)
     on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now()
     returning id, xmax = 0 as fresh`, [s.userId, d.endpoint, d.keys.p256dh, d.keys.auth]);
  await sql(`delete from push_devices where user_id = $1 and id not in
    (select id from push_devices where user_id = $1 order by created_at desc limit 10)`, [s.userId]);
  (await cookies()).set(DEVICE_COOKIE, r.id, { ...cookieOptions(), maxAge: 400 * 86_400 });
  if (r.fresh) await audit(s.userId, "alerts.on"); // the page repeats this call on every visit
});

/** Sends a test alert. */
export const PUT = api(async (_req, s) => {
  if (!(await allow(`push-test:${s.userId}`, 10, 900))) throw new UserError("Too many tests. Wait 15 minutes.", 429);
  const sent = await alertUser(s.userId, { title: "Alerts work", body: "Never Down will tell you here when it is time to post.", path: "/", tag: "test" });
  if (!sent) throw new UserError("The test could not be sent. Turn alerts off and on again.");
});

export const DELETE = api(async (req, s) => {
  const { endpoint } = z.object({ endpoint: z.string().max(2000) }).parse(await req.json());
  await sql("delete from push_devices where user_id = $1 and endpoint = $2", [s.userId, endpoint]);
  (await cookies()).delete(DEVICE_COOKIE);
  await audit(s.userId, "alerts.off");
});
