import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Never Down", description: "Schedule your videos once, post them everywhere." };
export const viewport: Viewport = { themeColor: "#031927" };
export const dynamic = "force-dynamic";

export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
