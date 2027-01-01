"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { changePassword, forgot, resetPassword, signIn, signOut, signUp, startMfa, verifyMfa, type FormState, type MfaSetup } from "@/app/actions";
import { Wheel } from "./wheel";

function Note({ s }: { s: FormState }) {
  if (s.error) return <p className="note bad" role="alert">{s.error}</p>;
  if (s.info) return <p className="note" role="status">{s.info}</p>;
  return null;
}

type Mode = "in" | "up" | "forgot";
const COPY = { in: ["Sign in", signIn], up: ["Create account", signUp], forgot: ["Send reset link", forgot] } as const;

export function AuthForms({ notice }: { notice: FormState }) {
  const [mode, setMode] = useState<Mode>("in");
  return (
    <div className="gate">
      <p className="brand"><Wheel size={56} look="tile" />Never Down</p>
      <h1>{mode === "in" ? "Plan the week. Then go train." : mode === "up" ? "Create your account" : "Reset your password"}</h1>
      <Note s={notice} />
      <CredentialForm key={mode} mode={mode} />
      <div className="row">
        {mode !== "in" && <button className="link" onClick={() => setMode("in")}>Sign in</button>}
        {mode !== "up" && <button className="link" onClick={() => setMode("up")}>Create account</button>}
        {mode !== "forgot" && <button className="link" onClick={() => setMode("forgot")}>Forgot password</button>}
      </div>
      <small><Link href="/welcome">About</Link> · <Link href="/privacy">Privacy</Link> · <Link href="/terms">Terms</Link></small>
    </div>
  );
}

function CredentialForm({ mode }: { mode: Mode }) {
  const [label, action] = COPY[mode];
  const [s, run, busy] = useActionState<FormState, FormData>(action, {});
  return (
    <form action={run} className="stack">
      <label>Email<input name="email" type="email" autoComplete="email" required /></label>
      {mode !== "forgot" && <label>Password
        <input name="password" type="password" required minLength={mode === "up" ? 12 : undefined}
          autoComplete={mode === "up" ? "new-password" : "current-password"} />
        {mode === "up" && <small>At least 12 characters</small>}</label>}
      <Note s={s} />
      <button disabled={busy}>{label}</button>
    </form>
  );
}

export function MfaStart() {
  const [s, run, busy] = useActionState<MfaSetup, FormData>(startMfa, {});
  return (
    <div className="gate">
      <p className="brand"><Wheel size={56} look="tile" />Never Down</p>
      <h1>Turn on two-step login</h1>
      {!s.qr ? <>
        <p>This app can post to your accounts, so a password alone is not enough. You need an authenticator app such as Google Authenticator.</p>
        <form action={run} className="stack">
          <label>Confirm your password<input name="password" type="password" autoComplete="current-password" required /></label>
          <Note s={s} />
          <button disabled={busy}>Show QR code</button>
        </form>
      </> : <>
        <img className="qr" src={s.qr} alt="QR code for your authenticator app" width={200} height={200} />
        <p>Scan it, or type this key: <code className="secret">{s.secret}</code></p>
        <div className="note"><b>Save these backup codes now.</b> Each one lets you in once if you lose your phone.
          <pre>{s.backup?.join("\n")}</pre></div>
        <CodeForm />
      </>}
      <form action={signOut}><button className="link">Use another account</button></form>
    </div>
  );
}

export function MfaCode() {
  const [backup, setBackup] = useState(false);
  return (
    <div className="gate">
      <p className="brand"><Wheel size={56} look="tile" />Never Down</p>
      <h1>{backup ? "Use a backup code" : "Enter your code"}</h1>
      <p>{backup ? "Type one of the codes you saved when you turned on two-step login." : "Open your authenticator app and type the 6-digit code."}</p>
      <CodeForm key={String(backup)} backup={backup} />
      <button className="link" onClick={() => setBackup(!backup)}>{backup ? "Use my authenticator app" : "I lost my phone"}</button>
      <a href="/login">Use another account</a>
    </div>
  );
}

function CodeForm({ backup = false }: { backup?: boolean }) {
  const [s, run, busy] = useActionState<FormState, FormData>(verifyMfa, {});
  return (
    <form action={run} className="stack">
      <input type="hidden" name="kind" value={backup ? "backup" : "totp"} />
      <label>{backup ? "Backup code" : "6-digit code"}
        <input name="code" required autoFocus {...(backup ? { autoComplete: "off" } : { inputMode: "numeric", autoComplete: "one-time-code", maxLength: 6 })} /></label>
      <Note s={s} />
      <button disabled={busy}>Continue</button>
    </form>
  );
}

export function ResetForm({ token }: { token: string }) {
  const [s, run, busy] = useActionState<FormState, FormData>(resetPassword, {});
  return (
    <div className="gate">
      <p className="brand"><Wheel size={56} look="tile" />Never Down</p>
      <h1>Choose a new password</h1>
      <form action={run} className="stack">
        <input type="hidden" name="token" value={token} />
        <label>New password<input name="password" type="password" minLength={12} autoComplete="new-password" required />
          <small>At least 12 characters</small></label>
        <Note s={s} />
        <button disabled={busy}>Save password</button>
      </form>
      <a href="/login">Back to sign in</a>
    </div>
  );
}

export function PasswordForm() {
  const [s, run, busy] = useActionState<FormState, FormData>(changePassword, {});
  return (
    <form action={run} className="stack">
      <label>Current password<input name="current" type="password" autoComplete="current-password" required /></label>
      <label>New password<input name="password" type="password" minLength={12} autoComplete="new-password" required />
        <small>At least 12 characters</small></label>
      <Note s={s} />
      <button disabled={busy}>Change password</button>
    </form>
  );
}
