"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PLATFORMS, PLATFORM_NAME, type AccountRow, type Platform } from "@/lib/schema";
import { message, send } from "./client";

export function Accounts({ accounts, ready, notice }: {
  accounts: AccountRow[]; ready: Platform[]; notice: { bad: boolean; text: string } | null }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setError("");
    try { await fn(); } catch (e) { setError(message(e)); }
    setBusy(false);
  };
  const connect = (p: Platform) => act(async () => {
    window.location.assign((await send<{ url: string }>(`/connect/${p}`, "POST")).url);
  });
  const disconnect = (a: AccountRow) => act(async () => {
    if (!confirm(`Disconnect ${PLATFORM_NAME[a.platform]}? Its scheduled posts will be cancelled.`)) return;
    await send(`/api/accounts/${a.id}`, "DELETE");
    router.refresh();
  });
  return (
    <div className="narrow">
      <h1>Accounts</h1>
      <p>You sign in on the platform&apos;s own page. Never Down never sees your social media passwords.</p>
      {(error || notice) && <p className={`note ${error || notice?.bad ? "bad" : ""}`} role="status">{error || notice?.text}</p>}
      {PLATFORMS.map((p) => {
        const mine = accounts.filter((a) => a.platform === p);
        return (
          <section key={p} className="account" data-platform={p}>
            <div className="row spread">
              <h2>{PLATFORM_NAME[p]}</h2>
              {ready.includes(p)
                ? <button className={mine.length ? "secondary" : ""} disabled={busy} onClick={() => connect(p)}>
                    {mine.length ? "Add another" : `Connect ${PLATFORM_NAME[p]}`}</button>
                : <span className="muted">Add its app keys to the server first (see the setup guide)</span>}
            </div>
            {mine.map((a) => (
              <div key={a.id} className="row spread">
                <span>{a.username ? `@${a.username}` : a.display_name}
                  {a.status === "needs_reconnect" && <strong className="badtext"> Login expired</strong>}</span>
                <span className="row">
                  {a.status === "needs_reconnect" && <button disabled={busy} onClick={() => connect(p)}>Reconnect</button>}
                  <button className="link" disabled={busy} onClick={() => disconnect(a)}>Disconnect</button>
                </span>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
