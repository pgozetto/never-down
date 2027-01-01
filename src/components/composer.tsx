"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CAPTION_LIMIT, MAX_VIDEO_BYTES, PLATFORM_NAME, byProfile, whoIs, type AccountRow } from "@/lib/schema";
import { message, send, toLocalInput } from "./client";
import { CoverPicker, type CoverChoice } from "./cover";

type Creator = { nickname: string; privacy: string[]; maxSeconds: number; commentOff: boolean; duetOff: boolean; stitchOff: boolean };
type Draft = {
  on: boolean; caption: string | null; at: string | null; // null = same as the shared value
  ytTitle: string; ytPrivacy: string; kids: "" | "yes" | "no"; shareToFeed: boolean;
  privacy: string; comment: boolean; duet: boolean; stitch: boolean;
  commercial: boolean; ownBrand: boolean; paid: boolean; ai: boolean; consent: boolean;
};
const blank: Draft = {
  on: false, caption: null, at: null, ytTitle: "", ytPrivacy: "", kids: "", shareToFeed: true,
  // TikTok's rules: nothing may be pre-selected for the creator.
  privacy: "", comment: false, duet: false, stitch: false, commercial: false, ownBrand: false, paid: false, ai: false, consent: false,
};
const PRIVACY: Record<string, string> = {
  PUBLIC_TO_EVERYONE: "Everyone", MUTUAL_FOLLOW_FRIENDS: "Friends", FOLLOWER_OF_CREATOR: "Followers", SELF_ONLY: "Only me",
};

const readDuration = (url: string) => new Promise<number | null>((done) => {
  const v = document.createElement("video");
  v.preload = "metadata";
  v.onloadedmetadata = () => done(Number.isFinite(v.duration) && v.duration > 0 ? v.duration : null);
  v.onerror = () => done(null);
  v.src = url;
});

function upload(url: string, file: File, onProgress: (p: number) => void) {
  return new Promise<void>((done, fail) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.setRequestHeader("Content-Type", file.type);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    x.onload = () => (x.status < 300 ? done() : fail(new Error(x.status === 413 || /exceeded|too large/i.test(x.responseText)
      ? "This video is bigger than your storage plan allows" : "The upload failed. Please try again.")));
    x.onerror = () => fail(new Error("The upload was interrupted. Please try again."));
    x.send(file);
  });
}

export function Composer({ accounts, alertsOn, at }: { accounts: AccountRow[]; alertsOn: boolean; at: string | null }) {
  const router = useRouter();
  const [video, setVideo] = useState<{ id: string | null; url: string; name: string; seconds: number | null } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [when, setWhen] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => Object.fromEntries(accounts.map((a) => [a.id, blank])));
  const [creators, setCreators] = useState<Record<string, Creator | { error: string }>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [cover, setCover] = useState<CoverChoice | null>(null);
  const player = useRef<HTMLVideoElement>(null);
  const asked = useRef(new Set<string>());
  const preview = useRef<string | null>(null);

  useEffect(() => {
    const d = at ? new Date(at) : new Date(NaN);
    setWhen(toLocalInput(Number.isNaN(d.getTime()) ? new Date(Date.now() + 3_600_000) : d));
    return () => { if (preview.current) URL.revokeObjectURL(preview.current); };
  }, [at]);

  const edit = (id: string, p: Partial<Draft>) => { setError(""); setDrafts((d) => ({ ...d, [id]: { ...d[id], ...p } })); };
  const loadCreator = (id: string) => {
    if (asked.current.has(id)) return;
    asked.current.add(id);
    send<Creator>(`/api/accounts/${id}/creator`)
      .then((c) => setCreators((m) => ({ ...m, [id]: c })))
      .catch((e) => { asked.current.delete(id); setCreators((m) => ({ ...m, [id]: { error: message(e) } })); });
  };

  const pick = async (file?: File) => {
    if (!file) return;
    setError("");
    if (!["video/mp4", "video/quicktime"].includes(file.type)) return setError("Use an MP4 or MOV video");
    if (file.size > MAX_VIDEO_BYTES) return setError("The video can be up to 4 GB");
    if (preview.current) URL.revokeObjectURL(preview.current);
    const url = (preview.current = URL.createObjectURL(file));
    const seconds = await readDuration(url);
    setCover(null);
    setVideo({ id: null, url, name: file.name, seconds });
    if (!title) setTitle(file.name.replace(/\.[^.]+$/, "").slice(0, 120));
    setProgress(0);
    try {
      const v = await send<{ id: string; uploadUrl: string }>("/api/videos", "POST",
        { filename: file.name.slice(0, 255), mime: file.type, size: file.size, duration: seconds });
      await upload(v.uploadUrl, file, setProgress);
      await send(`/api/videos/${v.id}`, "POST");
      setVideo({ id: v.id, url, name: file.name, seconds });
    } catch (e) { setVideo(null); setError(message(e)); }
    setProgress(null);
  };

  const chosen = accounts.filter((a) => drafts[a.id].on);
  const reminders = chosen.filter((a) => a.mode === "reminder");
  // Names the account too when a platform has more than one.
  const label = (a: AccountRow) => PLATFORM_NAME[a.platform] + (accounts.filter((x) => x.platform === a.platform).length > 1 ? ` (${whoIs(a)})` : "");
  const toggle = (a: AccountRow, on: boolean) => {
    edit(a.id, { on });
    if (on && a.platform === "tiktok" && a.mode === "auto") loadCreator(a.id);
  };
  const problem = (): string | null => {
    if (!video?.id) return "Add a video";
    if (!chosen.length) return "Choose where to post";
    for (const a of chosen) {
      const d = drafts[a.id];
      if (!(d.at ?? when)) return `Choose a time for ${label(a)}`;
      if (a.mode === "reminder") continue;
      if (a.platform === "tiktok" && a.mode === "auto") {
        const c = creators[a.id];
        if (!c || "error" in c) return "TikTok details are not loaded yet";
        if (video.seconds && video.seconds > c.maxSeconds) return `This TikTok account allows videos up to ${c.maxSeconds} seconds`;
        if (!d.privacy) return `Choose who can view the ${label(a)} video`;
        if (d.commercial && !d.ownBrand && !d.paid) return "Say what the TikTok video promotes";
        if (!d.consent) return "Accept TikTok's music terms to post there";
      }
      if (a.platform === "youtube") {
        if (!d.ytPrivacy) return `Choose who can view the ${label(a)} video`;
        if (!d.kids) return `Say whether the ${label(a)} video is made for kids`;
      }
    }
    return null;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const p = problem();
    if (p) return setError(p);
    setBusy(true); setError("");
    try {
      await send(`/api/videos/${video!.id}/cover${cover?.ms != null ? `?ms=${cover.ms}` : ""}`, cover ? "PUT" : "DELETE", cover?.image);
      await send("/api/posts", "POST", {
        videoId: video!.id, title,
        reminders: reminders.map((a) => {
          const d = drafts[a.id];
          return { platform: a.platform, caption: d.caption ?? caption, scheduledAt: new Date(d.at ?? when).toISOString(),
            title: a.platform === "youtube" ? d.ytTitle || title.slice(0, 100) : "" };
        }),
        targets: chosen.filter((a) => a.mode !== "reminder").map((a) => {
          const d = drafts[a.id];
          const settings = a.mode === "draft" ? { draft: true } : a.platform === "instagram" ? { shareToFeed: d.shareToFeed }
            : a.platform === "youtube" ? { title: d.ytTitle || title.slice(0, 100), privacy: d.ytPrivacy, madeForKids: d.kids === "yes", aiGenerated: d.ai }
            : { privacy: d.privacy, comment: d.comment, duet: d.duet, stitch: d.stitch,
                ownBrand: d.commercial && d.ownBrand, paidPartnership: d.commercial && d.paid, aiGenerated: d.ai, consent: d.consent };
          return { accountId: a.id, platform: a.platform, caption: d.caption ?? caption, settings, scheduledAt: new Date(d.at ?? when).toISOString() };
        }),
      });
      router.push(reminders.length && !alertsOn ? "/accounts?scheduled=1" : "/");
    } catch (err) { setError(message(err)); setBusy(false); }
  };

  return (
    <form className="compose" onSubmit={submit}>
      <div className="stage">
        <label className={`drop${video ? " has" : ""}`} onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); if (progress === null) void pick(e.dataTransfer.files[0]); }}>
          <input type="file" accept="video/mp4,video/quicktime" disabled={progress !== null} onChange={(e) => pick(e.target.files?.[0])} />
          {video ? <video ref={player} src={video.url} muted playsInline controls /> : <span><b>Choose a video</b><br />or drop it here. MP4 or MOV.</span>}
        </label>
        {progress !== null && <p role="status"><progress max={100} value={progress} /> {progress < 100 ? `Uploading ${progress}%` : "Checking the file"}</p>}
        {video?.id && <p className="muted">{video.name} is ready.</p>}
        {video && <CoverPicker key={video.url} player={player} seconds={video.seconds} cover={cover} choose={setCover}
          onTiktok={chosen.some((a) => a.platform === "tiktok" && a.mode === "auto")} onYoutube={chosen.some((a) => a.platform === "youtube" && a.mode === "auto")} />}
      </div>

      <div className="stack">
        <h1>New post</h1>
        <label>Name<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required /></label>
        <label>Caption<textarea rows={5} value={caption} onChange={(e) => setCaption(e.target.value)} />
          <small>Used on every account unless you change it below.</small></label>
        <label>Date and time<input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} required /></label>

        <fieldset><legend>Where to post</legend>
          {byProfile(accounts).map((g) => <section key={g.name ?? ""} className="profile" aria-label={g.name ?? undefined}>
          {g.name && <label className="check profilehead"><input type="checkbox" checked={g.accounts.every((a) => drafts[a.id].on)}
            ref={(el) => { if (el) el.indeterminate = g.accounts.some((a) => drafts[a.id].on) && !g.accounts.every((a) => drafts[a.id].on); }}
            onChange={(e) => g.accounts.forEach((a) => toggle(a, e.target.checked))} /> <b>{g.name}</b> <span className="muted">Select all</span></label>}
          {g.accounts.map((a) => {
            const d = drafts[a.id];
            const text = d.caption ?? caption;
            return (
              <div key={a.id} className="target" data-platform={a.platform}>
                <label className="check big"><input type="checkbox" checked={d.on} onChange={(e) => toggle(a, e.target.checked)} /> {PLATFORM_NAME[a.platform]} <span className="muted">{a.mode === "reminder" ? "by reminder" : whoIs(a)}</span></label>
                {d.on && <div className="stack inner">
                  {a.mode === "reminder" && <p className="muted">Your phone gets an alert at this time, and you post with a few taps.</p>}
                  {a.mode === "draft" && <p className="muted">At this time the video goes to your TikTok inbox. Open TikTok&apos;s notification, paste the caption, and choose who can view it there.</p>}
                  {a.mode === "reminder" && a.platform === "youtube" && <label>YouTube title<input value={d.ytTitle} placeholder={title.slice(0, 100)} maxLength={100}
                    onChange={(e) => edit(a.id, { ytTitle: e.target.value })} /></label>}
                  {a.mode === "auto" && a.platform === "youtube" && <Youtube d={d} fallback={title.slice(0, 100)} edit={(p) => edit(a.id, p)} />}
                  {a.mode === "auto" && a.platform === "tiktok" && <Tiktok d={d} c={creators[a.id]} retry={() => loadCreator(a.id)} edit={(p) => edit(a.id, p)} />}
                  {a.mode === "auto" && a.platform === "instagram" && <label className="check"><input type="checkbox" checked={d.shareToFeed}
                    onChange={(e) => edit(a.id, { shareToFeed: e.target.checked })} /> Also show the Reel on my profile grid</label>}
                  {text.length > CAPTION_LIMIT[a.platform] && <p className="note bad">Too long: {text.length} of {CAPTION_LIMIT[a.platform]} characters</p>}
                  {d.caption === null
                    ? <button type="button" className="link" onClick={() => edit(a.id, { caption })}>Write a different caption</button>
                    : <label>{a.platform === "youtube" ? "Description" : "Caption"}<textarea rows={4} value={d.caption} onChange={(e) => edit(a.id, { caption: e.target.value })} /></label>}
                  {d.at === null
                    ? <button type="button" className="link" onClick={() => edit(a.id, { at: when })}>Use a different time</button>
                    : <label>Date and time<input type="datetime-local" value={d.at} onChange={(e) => edit(a.id, { at: e.target.value })} /></label>}
                </div>}
              </div>
            );
          })}
          </section>)}
          {accounts.filter((a) => a.mode !== "reminder").length > 1 && <p className="muted"><Link href="/accounts#profiles">Organize accounts in profiles</Link></p>}
        </fieldset>
        {error && <p className="note bad" role="alert">{error}</p>}
        <button disabled={busy || progress !== null}>{busy ? "Scheduling" : "Schedule post"}</button>
      </div>
    </form>
  );
}

type Part = { d: Draft; edit: (p: Partial<Draft>) => void };

function Youtube({ d, edit, fallback }: Part & { fallback: string }) {
  return <>
    <label>YouTube title<input value={d.ytTitle} placeholder={fallback} maxLength={100} onChange={(e) => edit({ ytTitle: e.target.value })} /></label>
    <label>Who can view<select value={d.ytPrivacy} onChange={(e) => edit({ ytPrivacy: e.target.value })}>
      <option value="" disabled>Choose</option><option value="public">Everyone</option>
      <option value="unlisted">Anyone with the link</option><option value="private">Only me</option></select></label>
    <label>Made for kids?<select value={d.kids} onChange={(e) => edit({ kids: e.target.value as Draft["kids"] })}>
      <option value="" disabled>Choose</option><option value="no">No</option><option value="yes">Yes</option></select></label>
    <label className="check"><input type="checkbox" checked={d.ai} onChange={(e) => edit({ ai: e.target.checked })} /> Contains realistic AI-made content</label>
  </>;
}

function Tiktok({ d, edit, c, retry }: Part & { c?: Creator | { error: string }; retry: () => void }) {
  if (!c) return <p className="muted">Loading your TikTok options</p>;
  if ("error" in c) return <p className="note bad">{c.error} <button type="button" className="link" onClick={retry}>Try again</button></p>;
  const box = (k: "comment" | "duet" | "stitch", label: string, off: boolean) =>
    <label className="check"><input type="checkbox" disabled={off} checked={d[k] && !off} onChange={(e) => edit({ [k]: e.target.checked })} /> {label}</label>;
  return <>
    <p>Posting as <b>{c.nickname}</b></p>
    <label>Who can view<select value={d.privacy} onChange={(e) => edit({ privacy: e.target.value })}>
      <option value="" disabled>Choose</option>
      {c.privacy.map((p) => <option key={p} value={p} disabled={p === "SELF_ONLY" && d.commercial && d.paid}>{PRIVACY[p] ?? p}</option>)}</select>
      {d.commercial && d.paid && <small>Paid partnerships cannot be private.</small>}</label>
    <div className="row" role="group" aria-label="Allow">{box("comment", "Comments", c.commentOff)}{box("duet", "Duet", c.duetOff)}{box("stitch", "Stitch", c.stitchOff)}</div>
    <label className="check"><input type="checkbox" checked={d.commercial} onChange={(e) => edit({ commercial: e.target.checked })} /> This video promotes a brand, product or service</label>
    {d.commercial && <div className="stack inner">
      <label className="check"><input type="checkbox" checked={d.ownBrand} onChange={(e) => edit({ ownBrand: e.target.checked })} /> Your brand</label>
      <label className="check"><input type="checkbox" checked={d.paid} onChange={(e) => edit({ paid: e.target.checked, privacy: e.target.checked && d.privacy === "SELF_ONLY" ? "" : d.privacy })} /> Branded content (paid partnership)</label>
      {(d.ownBrand || d.paid) && <small>Your video will be labeled “{d.paid ? "Paid partnership" : "Promotional content"}”.</small>}
    </div>}
    <label className="check"><input type="checkbox" checked={d.ai} onChange={(e) => edit({ ai: e.target.checked })} /> AI-generated content</label>
    <label className="check"><input type="checkbox" checked={d.consent} onChange={(e) => edit({ consent: e.target.checked })} /><span>By posting, you agree to TikTok&apos;s{" "}
      {d.commercial && d.paid && <><a href="https://www.tiktok.com/legal/page/global/bc-policy/en" target="_blank" rel="noreferrer">Branded Content Policy</a> and </>}
      <a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noreferrer">Music Usage Confirmation</a></span></label>
    <small>TikTok can take a few minutes to show the video on your profile.</small>
  </>;
}
