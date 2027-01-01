"use client";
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
