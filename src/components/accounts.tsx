"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PLATFORMS, PLATFORM_NAME, type AccountRow, type Platform } from "@/lib/schema";
import { Alerts } from "./alerts";
import { PlatformIcon } from "./icon";
import { message, send } from "./client";
import { Profiles } from "./profiles";

const HINT: Record<Platform, string> = {
  instagram: "Log in with Instagram or Facebook, then select your business portfolio and your Instagram account. It must be a creator or business account.",
  tiktok: "Log in and tap Authorize. Never Down sends each video to your TikTok inbox, and you finish the post there.",
  youtube: "Choose your Google account and tick every box it shows.",
};

export function Accounts({ accounts, ready, draftPlatforms, notice, pushKey }: {
  pushKey: string;
  accounts: AccountRow[]; ready: Platform[]; draftPlatforms: Platform[]; notice: { bad: boolean; text: string } | null }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState<Platform | null>(null);
  // Coming back with the browser's Back button can restore this page exactly as it was left.
  useEffect(() => {
    const reset = () => setOpening(null);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);
  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setError("");
    try { await fn(); } catch (e) { setError(message(e)); }
    setBusy(false);
  };
  const connect = async (p: Platform) => {
    setOpening(p); setError("");
    try {
      window.location.assign((await send<{ url: string }>(`/connect/${p}`, "POST")).url);
    } catch (e) { setError(message(e)); setOpening(null); }
  };
  const waiting = busy || opening !== null;
  const active = accounts.some((a) => a.status === "active");
  const disconnect = (a: AccountRow) => act(async () => {
    if (!confirm(`Disconnect ${PLATFORM_NAME[a.platform]}? Its scheduled posts will be cancelled.`)) return;
    await send(`/api/accounts/${a.id}`, "DELETE");
    router.refresh();
  });
  return (
    <div className="narrow">
      <h1>Accounts</h1>
      <p>{ready.length ? "Connect a platform and your videos go out by themselves. For the others, your phone" : "Your phone"} gets an alert at the planned time, with the video and caption ready to post.</p>
      {(error || notice) && <p className={`note ${error || notice?.bad ? "bad" : ""}`} role="status">{error || notice?.text}
        {!error && !notice?.bad && active && <> <Link href="/new">Schedule a video</Link></>}</p>}
      <Alerts pushKey={pushKey} />
      {[...PLATFORMS].sort((a, b) => Number(ready.includes(b)) - Number(ready.includes(a))).map((p) => {
        const mine = accounts.filter((a) => a.platform === p);
        return (
          <section key={p} className="account" data-platform={p}>
            <div className="row spread">
              <h2 className="with"><PlatformIcon p={p} />{PLATFORM_NAME[p]}</h2>
              {ready.includes(p)
                ? <button className={mine.length ? "secondary" : ""} disabled={waiting} onClick={() => connect(p)}>
                    {opening === p ? `Opening ${PLATFORM_NAME[p]}…` : mine.length ? "Add another" : `Connect ${PLATFORM_NAME[p]}`}</button>
                : <span className="muted">Posts by reminder</span>}
            </div>
            {ready.includes(p) && !mine.length && <p className="muted">{p === "tiktok" && !draftPlatforms.includes(p) ? "Log in and tap Authorize." : HINT[p]}</p>}
            {mine.map((a) => (
              <div key={a.id} className="row spread">
                <span>{a.username ? `@${a.username}` : a.display_name}
                  {a.mode === "draft" && <span className="muted"> Sends drafts to your inbox</span>}
                  {a.status === "needs_reconnect" && <strong className="badtext"> Login expired</strong>}</span>
                <span className="row">
                  {a.status === "needs_reconnect" && <button disabled={waiting} onClick={() => connect(p)}>Reconnect</button>}
                  <button className="link" disabled={waiting} onClick={() => disconnect(a)}>Disconnect</button>
                </span>
              </div>
            ))}
          </section>
        );
      })}
      <section className="account"><h2>Claude</h2><p className="muted">Ask Claude to schedule your videos for you.</p><Link href="/claude">Set up Claude</Link></section>
      {accounts.length > 1 && <Profiles accounts={accounts} />}
      {ready.length > 0 && <p className="muted">You log in on the platform&apos;s own page. Never Down never sees your social media passwords.</p>}
    </div>
  );
}
