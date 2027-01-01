"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PLATFORM_NAME, profilesOf, whoIs, type AccountRow } from "@/lib/schema";
import { PlatformIcon } from "./icon";
import { message, send } from "./client";

const NEW = "\n"; // cannot be a real name
/** Groups the connected accounts, so that New post shows them per person or brand. */
export function Profiles({ accounts }: { accounts: AccountRow[] }) {
  const router = useRouter();
  const [naming, setNaming] = useState<{ account: string } | { from: string } | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const names = profilesOf(accounts);
  const run = async (method: "PUT" | "PATCH", body: object) => {
    setBusy(true); setError("");
    try { await send("/api/profiles", method, body); setNaming(null); router.refresh(); } catch (e) { setError(message(e)); }
    setBusy(false);
  };
  const form = (save: () => void) => (
    <form className="row" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <input autoFocus required maxLength={40} value={text} onChange={(e) => setText(e.target.value)} aria-label="Profile name" placeholder="Profile name" style={{ flex: "1 1 160px", width: "auto" }} />
      <button disabled={busy}>Save</button><button type="button" className="secondary" onClick={() => setNaming(null)}>Cancel</button>
    </form>
  );
  return (
    <section className="account" id="profiles">
      <h2>Profiles</h2>
      <p className="muted">Put the accounts of one person or brand together. New post shows them in these groups.</p>
      {error && <p className="note bad" role="alert">{error}</p>}
      {accounts.map((a) => (
        <div key={a.id} className="stack" data-account={a.id}>
          <label className="assign"><span className="with"><PlatformIcon p={a.platform} /><span>{PLATFORM_NAME[a.platform]} <span className="muted">{whoIs(a)}</span></span></span>
            <select value={a.profile ?? ""} disabled={busy} onChange={(e) => {
              if (e.target.value === NEW) { setText(""); setNaming({ account: a.id }); } else void run("PUT", { accountId: a.id, profile: e.target.value || null });
            }}>
              <option value="">No profile</option>{names.map((n) => <option key={n}>{n}</option>)}<option value={NEW}>New profile…</option></select></label>
          {naming && "account" in naming && naming.account === a.id && form(() => run("PUT", { accountId: a.id, profile: text }))}
        </div>))}
      {names.map((n) => naming && "from" in naming && naming.from === n
        ? <div key={n}>{form(() => run("PATCH", { from: n, to: text }))}</div>
        : <button key={n} className="link" onClick={() => { setText(n); setNaming({ from: n }); }}>Rename {n}</button>)}
    </section>
  );
}
