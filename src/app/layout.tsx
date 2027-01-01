import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

const title = localFont({ src: "../fonts/unbounded.woff2", weight: "200 900", variable: "--title" });
const text = localFont({ src: "../fonts/host-grotesk.woff2", weight: "300 800", variable: "--text" });

export const metadata: Metadata = { title: "Never Down", description: "Schedule your videos once, post them everywhere." };
export const viewport: Viewport = { themeColor: "#031927", viewportFit: "cover" };
export const dynamic = "force-dynamic";

export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${title.variable} ${text.variable}`}><body>{children}</body></html>;
}
