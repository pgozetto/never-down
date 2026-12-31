import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { nothingDue } from "@/lib/wake";
import { tick } from "@/lib/worker";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

async function run(req: Request) {
  if (!safeEqual(req.headers.get("authorization") ?? "", `Bearer ${env("CRON_SECRET")}`))
    return new NextResponse(null, { status: 401 });
  try {
    if (await nothingDue()) return NextResponse.json({ jobs: [], asleep: true });
    return NextResponse.json({ jobs: await tick() });
  } catch (e) {
    console.error("tick failed", e instanceof Error ? e.message : "unknown");
    return NextResponse.json({ error: "tick failed" }, { status: 500 });
  }
}
export { run as GET, run as POST };
