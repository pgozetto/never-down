"use client";
import { useEffect, useState, type RefObject } from "react";
import { MAX_COVER_BYTES } from "@/lib/schema";
import { message } from "./client";

/** `ms` is set when the cover is a moment of the video. */
export type CoverChoice = { image: Blob; ms: number | null };
const MAX_SIDE = 1920;

/** Draws the picture as a JPEG that every platform accepts. */
async function toJpeg(source: CanvasImageSource, width: number, height: number): Promise<Blob> {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#fff"; // behind transparent images
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.drawImage(source, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.92, 0.8, 0.65, 0.5]) {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
    if (blob && blob.size <= MAX_COVER_BYTES) return blob;
  }
  throw new Error("This image could not be prepared. Try another one.");
}
const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

export function CoverPicker({ player, seconds, cover, choose, onTiktok, onYoutube }: {
  player: RefObject<HTMLVideoElement | null>; seconds: number | null; cover: CoverChoice | null;
  choose: (c: CoverChoice | null) => void; onTiktok: boolean; onYoutube: boolean;
}) {
  const [at, setAt] = useState(0);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const url = cover && URL.createObjectURL(cover.image);
    setPreview(url);
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [cover]);
  // Keeps the slider in step when the video's own controls are used.
  useEffect(() => {
    const v = player.current;
    if (!v) return;
    const follow = () => setAt(v.currentTime);
    v.addEventListener("timeupdate", follow);
    return () => v.removeEventListener("timeupdate", follow);
  }, [player]);

  const run = async (fn: () => Promise<void>) => {
    setError("");
    try { await fn(); } catch (e) { setError(message(e)); }
  };
  const useMoment = () => run(async () => {
    const v = player.current;
    if (!v || !v.videoWidth) throw new Error("This browser cannot show this video. Upload an image instead.");
    v.pause();
    if (v.seeking || v.readyState < 2) throw new Error("The video is still loading. Try again in a moment.");
    const ms = Math.round(v.currentTime * 1000);
    choose({ image: await toJpeg(v, v.videoWidth, v.videoHeight), ms });
  });
  const useImage = (file?: File) => run(async () => {
    if (!file) return;
    const picture = await createImageBitmap(file).catch(() => { throw new Error("That image could not be opened. Use a JPG or PNG."); });
    try { choose({ image: await toJpeg(picture, picture.width, picture.height), ms: null }); } finally { picture.close(); }
  });

  return (
    <section className="stack" aria-label="Cover">
      <h2>Cover <small>optional</small></h2>
      {preview && <div className="row"><img className="cover" src={preview} alt="Chosen cover" />
        <div><p>{cover?.ms != null ? `Moment ${clock(cover.ms / 1000)}` : "Your image"}</p>
          <button type="button" className="link" onClick={() => choose(null)}>Remove</button></div></div>}
      {seconds && <label>Pick a moment: {clock(at)}<input type="range" min={0} max={seconds} step={0.1} value={at}
        onChange={(e) => { const t = Number(e.target.value); setAt(t); player.current?.pause(); if (player.current) player.current.currentTime = t; }} /></label>}
      <div className="row">
        {seconds && <button type="button" className="secondary" onClick={useMoment}>Use this moment</button>}
        <label className="button secondary filebutton">Upload an image<input type="file" accept="image/jpeg,image/png,image/webp"
          onChange={(e) => { void useImage(e.target.files?.[0]); e.target.value = ""; }} /></label>
      </div>
      {error && <p className="note bad" role="alert">{error}</p>}
      {cover && cover.ms === null && onTiktok && <small>TikTok accepts only a moment from the video, so your image will not be used there.</small>}
      {cover && onYoutube && <small>YouTube needs a channel with a verified phone number: <a href="https://www.youtube.com/verify" target="_blank" rel="noreferrer">check yours</a>.</small>}
    </section>
  );
}
