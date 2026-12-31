import Link from "next/link";
import { Composer } from "@/components/composer";
import { readAs } from "@/lib/db";
import type { AccountRow } from "@/lib/schema";
import { requirePage } from "@/lib/session";

export default async function NewPost({ searchParams }: { searchParams: Promise<{ at?: string }> }) {
  const s = await requirePage();
  const data = await readAs<AccountRow>(s.userId, "select id, platform, username, display_name, avatar_url, status from social_accounts where status = 'active' order by platform");
  if (!data.length)
    return (
      <section className="empty">
        <h1>Connect an account first</h1>
        <p>Your videos need somewhere to go. Connect Instagram, TikTok or YouTube, then come back.</p>
        <Link className="button" href="/accounts">Connect an account</Link>
      </section>
    );
  return <Composer accounts={data} at={(await searchParams).at ?? null} />;
}
