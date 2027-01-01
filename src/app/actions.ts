"use server";
import { APIError } from "better-auth/api";
import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { allow, audit, sql } from "@/lib/db";
import { approveUrl, ASK_COOKIE, denyUrl, disconnectApps, readAsk } from "@/lib/apps";
import { emailAllowed } from "@/lib/env";
import { warnUser } from "@/lib/push";
import { authHeaders, DEVICE_COOKIE, readSession, requirePage } from "@/lib/session";

export type FormState = { error?: string; info?: string };
const email = z.email("Enter a valid email").transform((e) => e.toLowerCase());
const password = z.string().min(12, "Use at least 12 characters").max(128, "Use at most 128 characters");
const problem = (e: z.ZodError) => ({ error: e.issues[0].message });
const SLOW_DOWN = { error: "Too many tries. Wait 15 minutes." };

const ip = async () => (await headers()).get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
const code = (e: unknown) => {
  if (!(e instanceof APIError)) throw e; // a real fault, not a refused login
  return String(e.body?.code ?? "");
};

export async function signIn(_: FormState, f: FormData): Promise<FormState> {
  const p = email.safeParse(f.get("email"));
  if (!p.success) return problem(p.error);
  const from = await ip();
  if (!(await allow(`login:${from}`, 30, 900)) || !(await allow(`login:${p.data}:${from}`, 10, 900)) || !(await allow(`login:${p.data}`, 50, 900)))
    return SLOW_DOWN;
  try {
    await auth().api.signInEmail({ body: { email: p.data, password: String(f.get("password")) }, headers: await authHeaders() });
  } catch (e) {
    return code(e) === "EMAIL_NOT_VERIFIED" ? { error: "Confirm your email first. We sent you a new link." } : { error: "Wrong email or password" };
  }
  redirect("/mfa");
}

export async function signUp(_: FormState, f: FormData): Promise<FormState> {
  const p = z.object({ email, password }).safeParse(Object.fromEntries(f));
  if (!p.success) return problem(p.error);
  if (!(await allow(`signup:${await ip()}`, 10, 3600))) return SLOW_DOWN;
  // The same reply either way, so nobody can find out which emails are registered or allowed.
  const info = "If this email is allowed, a confirmation link is on its way.";
  if (!emailAllowed(p.data.email)) return { info };
  try {
    await auth().api.signUpEmail({ body: { ...p.data, name: p.data.email }, headers: await authHeaders() });
  } catch (e) {
    console.error("sign-up refused", code(e));
  }
  return { info };
}

export async function forgot(_: FormState, f: FormData): Promise<FormState> {
  const p = email.safeParse(f.get("email"));
  if (!p.success) return problem(p.error);
  if (!(await allow(`forgot:${await ip()}`, 10, 3600)) || !(await allow(`forgot:${p.data}`, 3, 3600))) return SLOW_DOWN;
  await auth().api.requestPasswordReset({ body: { email: p.data }, headers: await authHeaders() }).catch(code);
  return { info: "If the account exists, a reset link is on its way." };
}

export async function resetPassword(_: FormState, f: FormData): Promise<FormState> {
  const p = z.object({ token: z.string().min(1), password }).safeParse(Object.fromEntries(f));
  if (!p.success) return problem(p.error);
  if (!(await allow(`reset:${await ip()}`, 10, 3600))) return SLOW_DOWN;
  try {
    await auth().api.resetPassword({ body: { token: p.data.token, newPassword: p.data.password } });
  } catch (e) {
    code(e);
    return { error: "That link expired or was already used. Ask for a new one." };
  }
  redirect("/login?changed=1");
}

export type MfaSetup = FormState & { qr?: string; secret?: string; backup?: string[] };

/** First visit only: creates the authenticator secret and the backup codes. */
export async function startMfa(_: MfaSetup, f: FormData): Promise<MfaSetup> {
  if ((await readSession()) !== "setup") redirect("/");
  if (!(await allow(`setup:${await ip()}`, 10, 900))) return SLOW_DOWN;
  try {
    const r = await auth().api.enableTwoFactor({ body: { password: String(f.get("password")), method: "totp" }, headers: await authHeaders() });
    if (!("totpURI" in r)) return { error: "Could not start two-step login" };
    return { qr: await QRCode.toDataURL(r.totpURI, { margin: 1, width: 400 }), secret: new URL(r.totpURI).searchParams.get("secret")!, backup: r.backupCodes };
  } catch (e) {
    code(e);
    return { error: "Wrong password" };
  }
}

export async function verifyMfa(_: FormState, f: FormData): Promise<FormState> {
  const backup = f.get("kind") === "backup";
  const value = String(f.get("code")).trim();
  if (!backup && !/^\d{6}$/.test(value)) return { error: "Enter the 6-digit code" };
  if (!(await allow(`mfa:${await ip()}`, 30, 900))) return SLOW_DOWN;
  try {
    const first = (await readSession()) === "setup";
    const args = { body: { code: value }, headers: await authHeaders() };
    const r = backup ? await auth().api.verifyBackupCode(args) : await auth().api.verifyTOTP(args);
    // Sessions opened with only the password, before two-step login existed, must not become full sessions.
    if (first) await auth().api.revokeOtherSessions({ headers: await authHeaders() });
    // A code opens one session only, even if someone saw it being typed.
    if (!backup && !(await allow(`code:${r.user.id}:${value}`, 1, 120))) {
      await auth().api.signOut({ headers: await authHeaders() });
      redirect("/login?error=code");
    }
    await audit(r.user.id, backup ? "login.backup" : "login");
    await warnUser(r.user.id, backup ? "A backup code was used to sign in" : "New sign-in to Never Down");
  } catch (e) {
    const c = code(e);
    if (c === "ACCOUNT_TEMPORARILY_LOCKED") return SLOW_DOWN;
    if (c === "INVALID_TWO_FACTOR_COOKIE" || c === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE") redirect("/login?error=again");
    return { error: backup ? "That backup code did not work" : "That code did not work. Try the newest one." };
  }
  redirect((await cookies()).has(ASK_COOKIE) ? "/connect" : "/"); // on the way from Claude
}

export async function changePassword(_: FormState, f: FormData): Promise<FormState> {
  const s = await requirePage();
  const p = password.safeParse(f.get("password"));
  if (!p.success) return problem(p.error);
  if (!(await allow(`password:${s.userId}`, 5, 900))) return SLOW_DOWN;
  try {
    await auth().api.changePassword({
      body: { currentPassword: String(f.get("current")), newPassword: p.data, revokeOtherSessions: true }, headers: await authHeaders() });
  } catch (e) {
    code(e);
    return { error: "The current password is wrong" };
  }
  await disconnectApps(s.userId);
  await audit(s.userId, "password.changed");
  await warnUser(s.userId, "Your password was changed");
  return { info: "Password changed. Other devices and Claude were signed out." };
}

export async function signOut(f: FormData) {
  const h = await authHeaders();
  const s = await readSession();
  const device = (await cookies()).get(DEVICE_COOKIE)?.value;
  if (typeof s !== "string") {
    if (f.get("everywhere")) { await sql("delete from push_devices where user_id = $1", [s.userId]); await disconnectApps(s.userId); }
    else if (device) await sql("delete from push_devices where user_id = $1 and id::text = $2", [s.userId, device]);
  }
  (await cookies()).delete(DEVICE_COOKIE);
  if (f.get("everywhere")) await auth().api.revokeSessions({ headers: h }).catch(code);
  await auth().api.signOut({ headers: h }).catch(code);
  redirect("/login");
}

/** The user's answer to "may Claude use Never Down?". */
export async function answerClaude(_: FormState, f: FormData): Promise<FormState> {
  const s = await requirePage();
  const jar = await cookies();
  const r = readAsk(jar.get(ASK_COOKIE)?.value);
  // The form must belong to the request in the cookie, in case a second one arrived meanwhile.
  if (!r || r.ask.code_challenge !== f.get("challenge")) return { error: "This request is too old. Go back to Claude and press Connect again." };
  if (!(await allow(`connect:${s.userId}`, 20, 900))) return SLOW_DOWN;
  jar.delete(ASK_COOKIE);
  redirect(f.get("answer") === "yes" ? await approveUrl(s.userId, r.ask, r.name) : denyUrl(r.ask));
}

export async function disconnectClaude(f: FormData) {
  const s = await requirePage();
  const [c] = await sql<{ name: string }>("delete from app_connections where user_id = $1 and id::text = $2 returning name", [s.userId, String(f.get("id"))]);
  if (c) await audit(s.userId, "app.disconnected", { title: c.name });
  revalidatePath("/claude");
}
