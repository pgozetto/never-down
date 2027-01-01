"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PLATFORM_NAME, type Platform, type TargetRow } from "@/lib/schema";
import { message, send } from "./client";
import { LocalTime } from "./time";

export type PostNowData = {
  id: string; platform: Platform; caption: string; status: TargetRow["status"]; scheduled_at: string;
  title: string; video_title: string | null; filename: string; mime: string; size: number; coverUrl: string | null; mode: "draft" | "reminder";
};
/** Where a video is posted from a browser. */
const UPLOAD_PAGE: Record<Platform, string> = {
  instagram: "https://www.instagram.com/", tiktok: "https://www.tiktok.com/upload", youtube: "https://www.youtube.com/upload",
};
const MAX_SHARE = 1024 ** 3; // the video is held in memory while sharing

async function fetchVideo(url: string, size: number, onProgress: (p: number) => void): Promise<Blob> {
  const res = await fetch(url).catch(() => null);
  if (!res?.ok || !res.body) throw new Error("The video did not load. Please try again.");
  const parts: BlobPart[] = [];
  const reader = res.body.getReader();
  for (let got = 0; ;) {
    const { done, value } = await reader.read().catch(() => { throw new Error("The connection dropped. Please try again."); });
    if (done) return new Blob(parts);
    parts.push(value);
    onProgress(Math.min(100, Math.round(((got += value.length) / size) * 100)));
  }
}

export function PostNow({ t }: { t: PostNowData }) {
  const router = useRouter();
  const name = PLATFORM_NAME[t.platform];
  const [canShare, setCanShare] = useState<boolean | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [copied, setCopied] = useState("");
  const [shared, setShared] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [byHand, setByHand] = useState(false);
  const draft = t.mode === "draft";
  const preview = useRef<string | null>(null);

  useEffect(() => {
    const sample = new File(["x"], "video.mp4", { type: "video/mp4" });
    setCanShare(t.size <= MAX_SHARE && matchMedia("(pointer: coarse)").matches && !!navigator.canShare?.({ files: [sample] }));
    return () => { if (preview.current) URL.revokeObjectURL(preview.current); };
  }, [t.size]);

  const run = async (fn: () => Promise<void>) => {
    setError("");
    try { await fn(); } catch (e) { setError(message(e)); }
  };
  const copy = (what: string, text: string) => run(async () => {
    try { await navigator.clipboard.writeText(text); } catch { throw new Error("Could not copy. Press and hold the text to copy it."); }
    setCopied(what);
  });
  const getVideo = () => run(async () => {
    setProgress(0);
    try {
      const { url } = await send<{ url: string }>(`/api/targets/${t.id}/video`);
      const blob = await fetchVideo(url, t.size, setProgress);
      const f = new File([blob], t.filename, { type: t.mime });
      preview.current = URL.createObjectURL(f);
      setFile(f);
    } finally { setProgress(null); }
  });
  const download = () => run(async () => {
    window.location.assign((await send<{ url: string }>(`/api/targets/${t.id}/video`)).url);
  });
  // The phone opens its share menu only as a direct answer to a tap, so nothing may be awaited before share().
  const share = () => run(async () => {
    if (t.caption) void navigator.clipboard?.writeText(t.caption).then(() => setCopied("caption"), () => {});
    try { await navigator.share({ files: [file!] }); setShared(true); }
    catch (e) { if (!(e instanceof Error && e.name === "AbortError")) throw new Error("The share menu did not open. Use “Save the video instead”."); }
  });
  const change = (body: object) => run(async () => {
    setBusy(true);
    try { await send(`/api/targets/${t.id}`, "PATCH", body); router.push("/"); router.refresh(); }
    finally { setBusy(false); }
  });

  if (t.status === "published" || t.status === "cancelled")
    return <div className="narrow"><h1>{t.status === "published" ? "Already posted" : "This post was cancelled"}</h1><p>{t.title}, {name}</p></div>;

  const openLink = <a className="button secondary" href={UPLOAD_PAGE[t.platform]} target="_blank" rel="noreferrer">Open {name}</a>;
  return (
    <div className="narrow" data-platform={t.platform}>
      <div><h1>{draft ? "Finish your post" : "Post"} on {name}</h1><p className="muted">{t.title}, planned for <LocalTime iso={t.scheduled_at} /></p></div>

      {draft && <section className="account">
        <h2>1. Open the draft in TikTok</h2>
        <p>Your video is already in TikTok. Open the app, go to <b>Inbox</b> and tap the notification about your video.</p>
        {!byHand && <button className="link" onClick={() => setByHand(true)}>I can&apos;t find the notification</button>}
      </section>}

      {(!draft || byHand) && <section className="account">
        <h2>{draft ? "Or post it yourself: " : "1. "}{canShare ? "Share the video" : "Save the video"}</h2>
        {file && <video className="ready" src={preview.current!} controls playsInline muted />}
        {progress !== null && <p role="status"><progress max={100} value={progress} /> Loading {progress}%</p>}
        {canShare && !file && <button disabled={progress !== null} onClick={getVideo}>Get the video</button>}
        {canShare && file && <><button onClick={share}>Share to {name}</button>
          <p className="muted">Choose {name} in the menu.{t.caption && " Your caption is copied at the same time, so you can paste it there."}</p></>}
        {canShare === false && <div className="row"><button onClick={download}>Save the video</button>{openLink}</div>}
        {canShare && <button className="link" onClick={download}>Save the video instead</button>}
      </section>}

      {t.coverUrl && <section className="account">
        <h2>Your cover</h2>
        <div className="row"><img className="cover" src={t.coverUrl} alt="Chosen cover" /><a className="button secondary" href={t.coverUrl}>Save the cover</a></div>
        <p className="muted">Pick this moment, or add this image, when {name} asks for a cover.</p>
      </section>}

      {(t.caption || (t.platform === "youtube" && t.video_title)) && <section className="account">
        <h2>2. Paste the text</h2>
        {t.platform === "youtube" && t.video_title && <div className="stack"><p className="caption"><b>{t.video_title}</b></p>
          <button className="secondary" onClick={() => copy("title", t.video_title!)}>{copied === "title" ? "Title copied" : "Copy title"}</button></div>}
        {t.caption && <><p className="caption">{t.caption}</p>
          <button className="secondary" onClick={() => copy("caption", t.caption)}>{copied === "caption" ? "Caption copied" : "Copy caption"}</button></>}
      </section>}

      {error && <p className="note bad" role="alert">{error}</p>}
      {shared && <p className="note" role="status">When it is posted on {name}, tap “I posted it”.</p>}
      <div className="row">
        <button disabled={busy} onClick={() => change({ action: "mark_published" })}>I posted it</button>
        {!draft && <button className="secondary" disabled={busy}
          onClick={() => change({ action: "reschedule", at: new Date(Date.now() + 3_600_000).toISOString() })}>Remind me in 1 hour</button>}
      </div>
    </div>
  );
}
