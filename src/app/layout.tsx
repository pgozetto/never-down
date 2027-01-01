import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

const text = localFont({ src: "../fonts/public-sans.woff2", weight: "100 900", variable: "--text" });

export const metadata: Metadata = { title: "Never Down", description: "Schedule your videos once, post them everywhere." };
export const viewport: Viewport = { themeColor: "#031927", viewportFit: "cover" };
export const dynamic = "force-dynamic";

export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={text.variable}><body>{children}</body></html>;
}
