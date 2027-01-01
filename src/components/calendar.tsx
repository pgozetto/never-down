"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { PLATFORM_NAME, type TargetRow } from "@/lib/schema";
import { message, send, toLocalInput } from "./client";
import { Loader } from "./wheel";

type View = "month" | "week" | "day";
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const monday = (d: Date) => addDays(d, -((d.getDay() + 6) % 7));
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
const STATUS: Record<TargetRow["status"], string> = {
  scheduled: "Scheduled", publishing: "Publishing now", ready: "Time to post", published: "Published",
  failed: "Failed", needs_review: "Check your profile", cancelled: "Cancelled",
};

export function range(view: View, at: Date): Date[] {
  if (view === "day") return [addDays(at, 0)];
  if (view === "week") return Array.from({ length: 7 }, (_, i) => addDays(monday(at), i));
  const first = monday(new Date(at.getFullYear(), at.getMonth(), 1));
  const last = addDays(monday(new Date(at.getFullYear(), at.getMonth() + 1, 0)), 7);
  const days: Date[] = [];
  for (let d = first; d < last; d = addDays(d, 1)) days.push(d);
  return days;
}

export function Calendar() {
  const [view, setView] = useState<View>("week");
  const [at, setAt] = useState<Date | null>(null); // set in the browser, where the time zone is known
  const [items, setItems] = useState<TargetRow[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<TargetRow | null>(null);
  const latest = useRef(0);

  useEffect(() => { setAt(new Date()); }, []);
  const load = useCallback(async () => {
    if (!at) return;
    const n = ++latest.current;
    const days = range(view, at);
    const q = new URLSearchParams({ from: days[0].toISOString(), to: addDays(days[days.length - 1], 1).toISOString() });
    try {
      const r = await send<{ targets: TargetRow[] }>(`/api/targets?${q}`);
      if (n === latest.current) { setItems(r.targets); setError(""); }
    } catch (e) { if (n === latest.current) setError(message(e)); }
  }, [at, view]);
  useEffect(() => {
    void load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);
  if (!at || (!items && !error)) return <Loader />;

  const days = range(view, at);
  const move = (n: number) => setAt(view === "month" ? new Date(at.getFullYear(), at.getMonth() + n, 1) : addDays(at, n * (view === "week" ? 7 : 1)));
  const heading = view === "day" ? at.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })
    : view === "month" ? at.toLocaleDateString(undefined, { month: "long", year: "numeric" })
    : `${days[0].toLocaleDateString(undefined, { day: "numeric", month: "short" })} – ${days[6].toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`;
  const slot = (d: Date) => {
    const s = new Date(d); s.setHours(18, 0, 0, 0);
    return s > new Date() ? s : new Date(Date.now() + 3_600_000);
  };
  const midnight = addDays(new Date(), 0);

  return (
    <>
      <div className="row spread bar">
        <h1>{heading}</h1>
        <div className="row">
          <div className="seg" role="group" aria-label="View">
            {(["day", "week", "month"] as View[]).map((v) =>
              <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{v[0].toUpperCase() + v.slice(1)}</button>)}
          </div>
          <div className="row">
          <button className="secondary" onClick={() => move(-1)} aria-label={`Previous ${view}`}>←</button>
          <button className="secondary" onClick={() => setAt(new Date())}>Today</button>
          <button className="secondary" onClick={() => move(1)} aria-label={`Next ${view}`}>→</button>
          </div>
          <Link className="button" href="/new">New post</Link>
        </div>
      </div>
      {error && <p className="note bad" role="alert">{error}</p>}
      <div className={`cal ${view}`}>
        {days.map((d) => {
          const list = (items ?? []).filter((t) => sameDay(new Date(t.scheduled_at), d));
          const label = d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
          return (
            <section key={d.toISOString()} aria-label={label}
              className={`day${sameDay(d, new Date()) ? " today" : ""}${view === "month" && d.getMonth() !== at.getMonth() ? " out" : ""}${list.length ? "" : " free"}`}>
              <div className="row spread dayhead">
                <span><b>{d.getDate()}</b> {d.toLocaleDateString(undefined, { weekday: "short" })}</span>
                {d >= midnight && <Link className="add" href={`/new?at=${encodeURIComponent(slot(d).toISOString())}`} aria-label={`New post on ${label}`}>+</Link>}
              </div>
              {list.map((t) => (
                <button key={t.id} className="chip" data-platform={t.platform} data-status={t.status} onClick={() => setOpen(t)}>
                  <span className="chipmeta">{time(t.scheduled_at)} {PLATFORM_NAME[t.platform]}</span>
                  <span className="chiptitle">{t.posts.title}</span>
                  {t.social_accounts.profile && <span className="chipwho">{t.social_accounts.profile}</span>}
                  {t.status !== "scheduled" && <span className="chipstatus">{STATUS[t.status]}</span>}
                </button>
              ))}
              {view === "day" && items && !list.length && <p className="muted">Nothing planned for this day.</p>}
            </section>
          );
        })}
      </div>
      {open && <Detail t={open} close={() => setOpen(null)} changed={() => { setOpen(null); void load(); }} />}
    </>
  );
}

function Detail({ t, close, changed }: { t: TargetRow; close: () => void; changed: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [at, setAt] = useState(toLocalInput(new Date(t.scheduled_at)));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sentDraft = t.social_accounts.mode === "draft" && t.status === "ready"; // a new time would send it twice
  useEffect(() => { ref.current?.showModal(); }, []);
  const act = async (body: object) => {
    setBusy(true); setError("");
    try { await send(`/api/targets/${t.id}`, "PATCH", body); changed(); }
    catch (e) { setError(message(e)); setBusy(false); }
  };
  return (
    <dialog ref={ref} onClose={close} aria-labelledby="detail-title">
      <h2 id="detail-title">{t.posts.title}</h2>
      <p>{PLATFORM_NAME[t.platform]}, {t.social_accounts.mode === "reminder" ? "by reminder" : t.social_accounts.username ? `@${t.social_accounts.username}` : t.social_accounts.display_name}. {STATUS[t.status]}.</p>
      {t.error && <p className={`note${t.status === "published" ? "" : " bad"}`}>{t.error}</p>}
      {t.caption && <p className="caption">{t.caption}</p>}
      {t.external_url && <p><a href={t.external_url} target="_blank" rel="noreferrer">Open on {PLATFORM_NAME[t.platform]}</a></p>}
      {((t.social_accounts.mode === "reminder" && t.status === "scheduled") || (t.social_accounts.mode !== "auto" && t.status === "ready")) &&
        <Link className={`button${t.status === "ready" ? "" : " secondary"}`} href={`/post/${t.id}`}>{t.social_accounts.mode === "draft" ? "Finish this post" : "Post it now"}</Link>}
      {(t.status === "scheduled" || t.status === "ready") && <>
        {!sentDraft && <label>Date and time<input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></label>}
        <div className="row">
          {!sentDraft && <button className={t.status === "ready" ? "secondary" : ""} disabled={busy || !at} onClick={() => act({ action: "reschedule", at: new Date(at).toISOString() })}>Save new time</button>}
          <button className="secondary" disabled={busy} onClick={() => act({ action: "cancel" })}>Cancel this post</button>
        </div>
      </>}
      {t.status === "failed" && <div className="row"><button disabled={busy} onClick={() => act({ action: "retry" })}>Post now</button>
        <button className="secondary" disabled={busy} onClick={() => act({ action: "cancel" })}>Remove this post</button></div>}
      {t.status === "needs_review" && <div className="row">
        <button disabled={busy} onClick={() => act({ action: "mark_published" })}>It is on my profile</button>
        <button className="secondary" disabled={busy} onClick={() => act({ action: "retry" })}>It is missing, post again</button>
      </div>}
      {error && <p className="note bad" role="alert">{error}</p>}
      <button className="link" onClick={() => ref.current?.close()}>Close</button>
    </dialog>
  );
}
