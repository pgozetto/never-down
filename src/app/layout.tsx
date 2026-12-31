import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Never Down", description: "Schedule your videos once, post them everywhere." };
export const dynamic = "force-dynamic";

export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
