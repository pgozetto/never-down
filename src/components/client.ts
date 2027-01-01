"use client";
import { MAX_VIDEO_BYTES } from "@/lib/schema";

export async function send<T = unknown>(url: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method, headers: body ? { "Content-Type": body instanceof Blob ? body.type : "application/json" } : {},
      body: body instanceof Blob ? body : body ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error("No connection. Check your internet and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) window.location.assign("/login");
  if (!res.ok) throw new Error(data.error ?? "Something went wrong. Please try again.");
  return data as T;
}
export const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const pad = (n: number) => String(n).padStart(2, "0");
/** Date to the value of <input type="datetime-local">, in the user's own time zone. */
export const toLocalInput = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

export const measure = (url: string) => new Promise<{ seconds: number | null; width: number; height: number }>((done) => {
  const v = document.createElement("video");
  v.preload = "metadata";
  v.onloadedmetadata = () => done({ seconds: Number.isFinite(v.duration) && v.duration > 0 ? v.duration : null, width: v.videoWidth, height: v.videoHeight });
  v.onerror = () => done({ seconds: null, width: 0, height: 0 });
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

export const videoProblem = (file: File) =>
  !["video/mp4", "video/quicktime"].includes(file.type) ? "Use an MP4 or MOV video" : file.size > MAX_VIDEO_BYTES ? "The video can be up to 4 GB" : null;

/** Uploads a file and has the server check it. Returns the video's id. */
export async function addVideo(file: File, seconds: number | null, onProgress: (p: number) => void) {
  const v = await send<{ id: string; uploadUrl: string }>("/api/videos", "POST",
    { filename: file.name.slice(0, 255), mime: file.type, size: file.size, duration: seconds });
  await upload(v.uploadUrl, file, onProgress);
  await send(`/api/videos/${v.id}`, "POST");
  return v.id;
}
