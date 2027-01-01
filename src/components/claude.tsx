"use client";
import { useActionState, useState } from "react";
import { answerClaude, disconnectClaude, type FormState } from "@/app/actions";
import { addVideo, message, readDuration, videoProblem } from "./client";
import { LocalTime } from "./time";

export function ConnectForm({ challenge }: { challenge: string }) {
  const [s, run, busy] = useActionState<FormState, FormData>(answerClaude, {});
  return (
    <form action={run} className="stack">
      <input type="hidden" name="challenge" value={challenge} />
      {s.error && <p className="note bad" role="alert">{s.error}</p>}
      <button name="answer" value="yes" disabled={busy}>Connect</button>
      <button name="answer" value="no" className="secondary" disabled={busy}>Cancel</button>
    </form>
  );
}

export type Connection = { id: string; name: string; created_at: string; last_used_at: string };
export function ClaudePage({ address, connections }: { address: string; connections: Connection[] }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="narrow">
      <h1>Claude</h1>
      <p>Ask Claude to post for you: &quot;Post this video on Instagram and YouTube tomorrow at 18:00.&quot;</p>
      <SendVideo />
      <section className="account stack">
        <h2>{connections.length ? "Connected" : "Connect Claude"}</h2>
        {connections.map((c) => (
          <form key={c.id} action={disconnectClaude} className="connection">
            <input type="hidden" name="id" value={c.id} />
            <span><b>{c.name}</b> <span className="muted">last used <LocalTime iso={c.last_used_at} /></span></span>
            <button className="link">Disconnect</button>
          </form>
        ))}
        <ol>
          <li>In Claude, open Settings, then Connectors.</li>
          <li>Choose Add custom connector.</li>
          <li>Name it Never Down and paste this address.</li>
          <li>Press Connect and sign in here.</li>
        </ol>
        <code className="secret">{address}</code>
        <button type="button" className="secondary" onClick={() => navigator.clipboard.writeText(address).then(() => setCopied(true), () => {})}>{copied ? "Copied" : "Copy address"}</button>
      </section>
    </div>
  );
}

function SendVideo() {
  const [progress, setProgress] = useState<number | null>(null);
  const [done, setDone] = useState("");
  const [error, setError] = useState("");
  const pick = async (file?: File) => {
    if (!file) return;
    setDone(""); setError(videoProblem(file) ?? "");
    if (videoProblem(file)) return;
    setProgress(0);
    const url = URL.createObjectURL(file);
    try {
      await addVideo(file, await readDuration(url), setProgress);
      setDone(file.name);
    } catch (e) { setError(message(e)); }
    URL.revokeObjectURL(url);
    setProgress(null);
  };
  return (
    <section className="account stack">
      <h2>Send a video to Claude</h2>
      <p className="muted">Claude can then schedule it. If you do not schedule it, it is deleted after about a day.</p>
      <label>Video<input type="file" accept="video/mp4,video/quicktime" disabled={progress !== null}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void pick(f); }} /></label>
      {progress !== null && <p role="status"><progress max={100} value={progress} /> {progress < 100 ? `Uploading ${progress}%` : "Checking the file"}</p>}
      {done && <p className="note" role="status">{done} is ready. Now tell Claude where and when to post it.</p>}
      {error && <p className="note bad" role="alert">{error}</p>}
    </section>
  );
}
