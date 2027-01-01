import "server-only";
import { createECDH, hkdfSync } from "node:crypto";
import { generateRequestDetails } from "web-push";
import { z } from "zod";
import { sql } from "./db";
import { appUrl, env } from "./env";

/** The browsers' own alert services. The server calls the address a browser gives it, so no other host is accepted. */
const SERVICES = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
export function isPushService(endpoint: string): boolean {
  if (!URL.canParse(endpoint)) return false;
  const u = new URL(endpoint);
  return u.protocol === "https:" && !u.port && !u.username && SERVICES.test(u.hostname);
}

const bytes = (n: number) => (s: string) => Buffer.from(s, "base64url").length === n;
export const deviceSchema = z.object({
  endpoint: z.string().max(2000).refine(isPushService, "This browser's alerts are not supported"),
  keys: z.object({ p256dh: z.base64url().refine(bytes(65)), auth: z.base64url().refine(bytes(16)) }),
});

/** The key pair that identifies this server to the alert services, derived so there is no extra secret to set up. */
export function pushKeys() {
  const ecdh = createECDH("prime256v1");
  const secret = Buffer.from(hkdfSync("sha256", env("TOKEN_ENCRYPTION_KEY"), "", "never-down web push v1", 32));
  ecdh.setPrivateKey(secret);
  return { publicKey: ecdh.getPublicKey("base64url"), privateKey: secret.toString("base64url") };
}

export type Alert = { title: string; body: string; path: string; tag: string };
type Device = { id: string; endpoint: string; p256dh: string; auth: string };

async function deliver(d: Device, alert: Alert): Promise<boolean> {
  const r = generateRequestDetails({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify(alert),
    { vapidDetails: { subject: appUrl().replace(/^http:/, "https:"), ...pushKeys() }, TTL: 6 * 3600, urgency: "high" });
  for (let n = 0; n < 3; n++) {
    if (n) await new Promise((done) => setTimeout(done, n * 1500));
    try {
      const res = await fetch(r.endpoint, { method: "POST", headers: r.headers as Record<string, string>,
        body: new Uint8Array(r.body!), redirect: "manual", signal: AbortSignal.timeout(10_000) });
      if (res.ok) return true;
      if (res.status === 404 || res.status === 410) { // alerts were turned off on the device
        await sql("delete from push_devices where id = $1", [d.id]);
        return false;
      }
      console.error("alert refused", res.status);
      if (res.status !== 429 && res.status < 500) return false;
    } catch (e) {
      console.error("alert failed", e instanceof Error ? e.name : "unknown");
    }
  }
  return false;
}

/** Alerts every device of this user. Returns how many accepted it. */
export async function alertUser(userId: string, alert: Alert): Promise<number> {
  const devices = await sql<Device>("select id, endpoint, p256dh, auth from push_devices where user_id = $1", [userId]);
  return (await Promise.all(devices.map((d) => deliver(d, alert)))).filter(Boolean).length;
}

/** Something happened that the owner should know about, in case it was not them. Never stops what was being done. */
export async function warnUser(userId: string, what: string) {
  await alertUser(userId, { title: what, body: "Was this not you? Open Security and change your password.", path: "/security", tag: "security" })
    .catch((e: Error) => console.error("security alert failed", e.message));
}
