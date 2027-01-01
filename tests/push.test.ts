import { createECDH } from "node:crypto";
import { expect, it } from "vitest";
import { deviceSchema, isPushService, pushKeys } from "@/lib/push";
import { postSchema } from "@/lib/schema";

it("alerts go only to the browsers' own services", () => {
  for (const ok of ["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-par02p.notify.windows.com/w/?token=x"])
    expect(isPushService(ok), ok).toBe(true);
  for (const bad of ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.test/x", "https://evil.test/fcm.googleapis.com", "https://evilpush.apple.com/x",
    "https://169.254.169.254/latest", "https://fcm.googleapis.com:8443/x", "https://a:b@fcm.googleapis.com/x", "nonsense"])
    expect(isPushService(bad), bad).toBe(false);
});

it("the server key pair is stable and valid", () => {
  process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  const k = pushKeys();
  expect(pushKeys()).toEqual(k);
  const e = createECDH("prime256v1");
  e.setPrivateKey(Buffer.from(k.privateKey, "base64url"));
  expect(e.getPublicKey("base64url")).toBe(k.publicKey);
  expect(deviceSchema.safeParse({ endpoint: "https://web.push.apple.com/x", keys: { p256dh: k.publicKey, auth: Buffer.alloc(16).toString("base64url") } }).success).toBe(true);
});

it("a post needs at least one place to go, and a reminder counts", () => {
  const p = { videoId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301", title: "x" };
  expect(postSchema.safeParse(p).success).toBe(false);
  expect(postSchema.safeParse({ ...p, reminders: [{ platform: "tiktok", caption: "", scheduledAt: new Date().toISOString() }] }).success).toBe(true);
});
