"use client";
import { useEffect, useState } from "react";

/** Rendered in the browser only, because the server does not know the user's time zone. */
export function LocalTime({ iso }: { iso: string }) {
  const [t, set] = useState("");
  useEffect(() => set(new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })), [iso]);
  return <time dateTime={iso}>{t}</time>;
}
