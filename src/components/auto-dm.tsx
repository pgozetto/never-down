"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { AccountRow, DmMessage, DmRule } from "@/lib/schema";
import { bytes, splitWords } from "@/lib/words";
import { message, send } from "./client";
import { LocalTime } from "./time";

type Post = { id: string; label: string; image: string | null };
const STATUS: Record<DmMessage["status"], string> = { waiting: "Waiting", sending: "Sending", sent: "Sent", failed: "Not sent" };

export function AutoDm({ accounts, rules, log }: { accounts: AccountRow[]; rules: DmRule[]; log: DmMessage[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<DmRule | "new" | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await fn(); router.refresh(); } catch (e) { setError(message(e)); }
    setBusy(false);
  };
  const ready = accounts.filter((a) => a.status === "active");
  const problem = rules.find((r) => r.active && r.problem)?.problem;
  return (
    <div className="narrow">
      <h1>Auto DM</h1>
      <p>Someone comments your word on Instagram, and Never Down sends them your message privately.</p>
      {error && <p className="note bad" role="alert">{error}</p>}
      {problem && <p className="note bad" role="alert">{problem} <Link href="/accounts">Open Accounts</Link></p>}
      {!ready.length
        ? <p className="note">{accounts.length ? "Your Instagram login expired." : "Connect Instagram first."} <Link href="/accounts">Open Accounts</Link></p>
        : editing
          ? <Editor key={editing === "new" ? "new" : editing.id} rule={editing === "new" ? null : editing} accounts={ready}
              done={() => { setEditing(null); router.refresh(); }} cancel={() => setEditing(null)} />
          : <div className="row"><button onClick={() => setEditing("new")}>New Auto DM</button></div>}

      {rules.map((r) => editing !== "new" && editing?.id === r.id ? null : (
        <section key={r.id} className={`account ${r.active ? "" : "off"}`} data-rule={r.id}>
          <div className="row spread">
            <div className="words">{r.words.map((w) => <span key={w}>{w}</span>)}</div>
            <b className={r.active ? "oktext" : "muted"}>{r.active ? "On" : "Off"}</b>
          </div>
          <p><b>@{accounts.find((a) => a.id === r.account_id)?.username}</b></p>
          <p className="dmtext">{r.message}</p>
          <p className="muted">{r.media_id ? `Only on: ${r.media_label || "one post"}` : "On your newest 50 posts"}
            . {r.sent} sent.</p>
          <div className="row">
            <button className="secondary" disabled={busy} onClick={() => act(() => send(`/api/dm/${r.id}`, "PATCH", { active: !r.active }))}>{r.active ? "Turn off" : "Turn on"}</button>
            <button className="secondary" disabled={busy || !ready.length} onClick={() => setEditing(r)}>Edit</button>
            <button className="link" disabled={busy} onClick={() => confirm("Delete this Auto DM and its list of sent messages?") && act(() => send(`/api/dm/${r.id}`, "DELETE"))}>Delete</button>
          </div>
        </section>))}

      {log.length > 0 && <section className="account">
        <h2>Latest messages</h2>
        <ul className="log">{log.map((m) => (
          <li key={m.id}><span>{m.username ? `@${m.username}` : "Someone"} <b className={m.status === "failed" ? "badtext" : "oktext"}>{STATUS[m.status]}</b>
            {m.error && <small><br />{m.error}</small>}</span><LocalTime iso={m.created_at} /></li>))}</ul>
      </section>}
      <p className="muted">Comments are checked every minute. Each person gets at most one message a day from the same Auto DM. If they do not follow you, it arrives in their message requests.</p>
    </div>
  );
}

function Editor({ rule, accounts, done, cancel }: { rule: DmRule | null; accounts: AccountRow[]; done: () => void; cancel: () => void }) {
  const [account, setAccount] = useState(accounts.find((a) => a.id === rule?.account_id)?.id ?? accounts[0].id);
  const [words, setWords] = useState(rule?.words.join(", ") ?? "");
  const [text, setText] = useState(rule?.message ?? "");
  const [reply, setReply] = useState(rule?.reply ?? "");
  const [one, setOne] = useState(!!rule?.media_id);
  const [post, setPost] = useState<Pick<Post, "id" | "label"> | null>(rule?.media_id ? { id: rule.media_id, label: rule.media_label ?? "" } : null);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const left = 1000 - bytes(text.trim());
  const load = async (id: string) => {
    setPosts(null); setError("");
    try { setPosts(await send<Post[]>(`/api/dm/posts?account=${id}`)); } catch (e) { setError(message(e)); setPosts([]); }
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (one && !post) return setError("Choose a post");
    setBusy(true); setError("");
    try {
      await send(rule ? `/api/dm/${rule.id}` : "/api/dm", rule ? "PUT" : "POST", {
        accountId: account, words: splitWords(words), message: text, reply, mediaId: one ? post!.id : null, mediaLabel: one ? post!.label : null });
      done();
    } catch (x) { setError(message(x)); setBusy(false); }
  };
  return (
    <form className="account stack" onSubmit={save}>
      <h2>{rule ? "Edit Auto DM" : "New Auto DM"}</h2>
      <label>Instagram account<select name="account" value={account} onChange={(e) => { setAccount(e.target.value); setPost(null); if (one) load(e.target.value); }}>
        {accounts.map((a) => <option key={a.id} value={a.id}>@{a.username}{a.profile && ` (${a.profile})`}</option>)}</select>
        <small>This Auto DM works only on this account. <Link href="/accounts">Connect another account</Link></small></label>
      <label>When a comment has one of these words<input name="words" required value={words} placeholder="grupo, chat" autoCapitalize="none" onChange={(e) => setWords(e.target.value)} />
        <small>Separate words with commas. Capital letters and accents do not matter.</small></label>
      <label>Send this message<textarea name="message" required rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Oss! Here is the link to the group: https://" />
        <small className={left < 0 ? "badtext" : ""}>{left < 0 ? `Too long by ${-left}` : `${left} characters left`}</small></label>
      <label>Also answer under the comment (optional)<input name="reply" maxLength={300} value={reply} placeholder="Sent! Check your DMs" onChange={(e) => setReply(e.target.value)} />
        <small>Everyone can see this one. It helps people find your message.</small></label>
      <fieldset><legend>Which posts</legend>
        <label className="check"><input type="radio" name="scope" checked={!one} onChange={() => setOne(false)} /> Every post (your newest 50)</label>
        <label className="check"><input type="radio" name="scope" checked={one} onChange={() => { setOne(true); if (!posts) load(account); }} /> Only one post</label>
        {one && post && <p className="muted">Chosen: {post.label}</p>}
        {one && (!posts ? rule?.media_id && post?.id === rule.media_id
          ? <button type="button" className="link" onClick={() => load(account)}>Choose another post</button>
          : <p className="muted">Loading your posts</p>
          : posts.length ? <div className="posts">{posts.map((p) => (
            <button key={p.id} type="button" title={p.label} aria-label={p.label} aria-pressed={post?.id === p.id} onClick={() => setPost(p)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {p.image ? <img src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : p.label}</button>))}</div>
            : !error && <p className="muted">No posts found.</p>)}
      </fieldset>
      {error && <p className="note bad" role="alert">{error}</p>}
      <div className="row"><button disabled={busy || left < 0}>{busy ? "Saving" : rule ? "Save" : "Turn on Auto DM"}</button>
        <button type="button" className="secondary" onClick={cancel}>Cancel</button></div>
      <p className="muted">It works for new comments, from now on.</p>
    </form>
  );
}
