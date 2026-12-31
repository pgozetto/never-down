import { beforeAll, describe, expect, it } from "vitest";
import { range } from "@/components/calendar";
import { open, seal } from "@/lib/crypto";
import { emailAllowed } from "@/lib/env";
import { chunkPlan } from "@/lib/platforms/tiktok";
import { scheduleProblem, tiktokSettings, youtubeSettings } from "@/lib/schema";

beforeAll(() => { process.env.TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64"); });

describe("token encryption", () => {
  it("round-trips and never repeats", () => {
    expect(open(seal("secret", "a:access"), "a:access")).toBe("secret");
    expect(seal("secret", "a:access")).not.toBe(seal("secret", "a:access"));
  });
  it("rejects a token copied to another account, or altered", () => {
    const s = seal("secret", "a:access");
    expect(() => open(s, "b:access")).toThrow();
    const [v, iv, tag, body] = s.split(".");
    expect(() => open([v, iv, tag, (body[0] === "A" ? "B" : "A") + body.slice(1)].join("."), "a:access")).toThrow();
  });
});

it("TikTok chunks follow the size rules for every file size", () => {
  const MB = 1024 * 1024;
  for (const size of [1, MB, 5 * MB, 20 * MB - 1, 20 * MB, 25 * MB + 3, 64 * MB, 65 * MB, 4096 * MB]) {
    const { chunkSize, count } = chunkPlan(size);
    expect(count).toBe(Math.floor(size / chunkSize));
    expect(count).toBeLessThanOrEqual(1000);
    if (count > 1) expect(chunkSize).toBeGreaterThanOrEqual(5 * MB);
    expect(chunkSize).toBeLessThanOrEqual(64 * MB);
    expect(size - chunkSize * (count - 1)).toBeLessThanOrEqual(128 * MB);
  }
});

it("sign-up is closed unless an email is listed", () => {
  process.env.ALLOWED_EMAILS = "";
  expect(emailAllowed("a@x.dev")).toBe(false);
  process.env.ALLOWED_EMAILS = "A@x.dev, b@x.dev";
  expect(emailAllowed("a@X.dev")).toBe(true);
  expect(emailAllowed("c@x.dev")).toBe(false);
});

it("creator choices must be explicit", () => {
  const t = { privacy: "SELF_ONLY", comment: false, duet: false, stitch: false, ownBrand: false, paidPartnership: false, aiGenerated: false, consent: true };
  expect(tiktokSettings.safeParse(t).success).toBe(true);
  expect(tiktokSettings.safeParse({ ...t, privacy: undefined }).success).toBe(false);
  expect(tiktokSettings.safeParse({ ...t, consent: false }).success).toBe(false);
  expect(tiktokSettings.safeParse({ ...t, paidPartnership: true }).success).toBe(false);
  expect(youtubeSettings.safeParse({ title: "x", privacy: "public", aiGenerated: false }).success).toBe(false);
});

it("schedule window", () => {
  const now = Date.now();
  expect(scheduleProblem(new Date(now + 1000).toISOString(), now)).toBeNull();
  expect(scheduleProblem(new Date(now - 3_600_000).toISOString(), now)).toMatch(/passed/);
  expect(scheduleProblem(new Date(now + 400 * 86_400_000).toISOString(), now)).toMatch(/one year/);
});

it("calendar months are whole weeks starting on Monday", () => {
  for (let m = 0; m < 24; m++) {
    const days = range("month", new Date(2026, m, 15));
    expect(days.length % 7).toBe(0);
    expect(days[0].getDay()).toBe(1);
    expect(days.filter((d) => d.getMonth() === m % 12).length).toBe(new Date(2026, m + 1, 0).getDate());
  }
});
