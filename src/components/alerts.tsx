"use client";
import { useEffect, useState } from "react";
import { message, send } from "./client";

type State = "loading" | "off" | "on" | "blocked" | "iphone" | "unsupported";
const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
// iPads present themselves as Macs, but only iPads have a touch screen.
const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export function Alerts({ pushKey }: { pushKey: string }) {
  const [state, setState] = useState<State>("loading");
  const [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      if (!supported()) return setState(isApple() ? "iphone" : "unsupported");
      if (Notification.permission === "denied") return setState("blocked");
      const sub = await (await navigator.serviceWorker.register("/sw.js")).pushManager.getSubscription();
      if (!sub) return setState("off");
      await send("/api/push", "POST", sub.toJSON()); // the server may have forgotten this device, for example after a sign-out
      setState("on");
    })().catch(() => setState("off"));
  }, []);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setNote(null);
    try { await fn(); } catch (e) { setNote({ bad: true, text: message(e) }); }
    setBusy(false);
  };
  const turnOn = () => act(async () => {
    if ((await Notification.requestPermission()) !== "granted")
      return setState(Notification.permission === "denied" ? "blocked" : "off");
    await navigator.serviceWorker.register("/sw.js");
    const sub = await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pushKey });
    await send("/api/push", "POST", sub.toJSON());
    setState("on");
    await send("/api/push", "PUT");
    setNote({ bad: false, text: "Done. A test alert is on its way." });
  });
  const turnOff = () => act(async () => {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) { await send("/api/push", "DELETE", { endpoint: sub.endpoint }); await sub.unsubscribe(); }
    setState("off");
  });

  return (
    <section className="account" aria-label="Alerts">
      <div className="row spread">
        <h2>Alerts on this device</h2>
        {state === "off" && <button disabled={busy} onClick={turnOn}>{busy ? "Turning on…" : "Turn on alerts"}</button>}
        {state === "on" && <span className="oktext">On</span>}
      </div>
      {state === "off" && <p className="muted">Do this on the phone you post from. At the planned time it gets an alert, with the video and caption ready.</p>}
      {state === "on" && <div className="row">
        <button className="link" disabled={busy} onClick={() => act(async () => { await send("/api/push", "PUT"); setNote({ bad: false, text: "A test alert is on its way." }); })}>Send a test</button>
        <button className="link" disabled={busy} onClick={turnOff}>Turn off</button>
      </div>}
      {state === "iphone" && <div className="stack">
        <p>On an iPhone or iPad, alerts work after you add Never Down to your Home Screen:</p>
        <ol><li>In Safari, tap the Share button.</li><li>Tap <b>Add to Home Screen</b>.</li>
          <li>Open Never Down from the new icon, sign in, and come back to this page.</li></ol></div>}
      {state === "blocked" && <p className="note bad">Alerts are blocked for this site. Allow notifications for Never Down in your browser or phone settings, then reload this page.</p>}
      {state === "unsupported" && <p className="muted">This browser cannot show alerts. Open Never Down in Chrome or Safari on your phone.</p>}
      {note && <p className={`note ${note.bad ? "bad" : ""}`} role="status">{note.text}</p>}
    </section>
  );
}
