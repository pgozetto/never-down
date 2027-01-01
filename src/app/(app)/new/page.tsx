import { Composer } from "@/components/composer";
import { readAs, sql } from "@/lib/db";
import { PLATFORMS, type AccountRow } from "@/lib/schema";
import { requirePage } from "@/lib/session";

export default async function NewPost({ searchParams }: { searchParams: Promise<{ at?: string }> }) {
  const s = await requirePage();
  const connected = await readAs<AccountRow>(s.userId, "select id, platform, username, display_name, avatar_url, status, mode, profile from social_accounts where status = 'active' and mode <> 'reminder' order by platform, created_at");
  const [{ on }] = await sql<{ on: boolean }>("select exists (select 1 from push_devices where user_id = $1) as on", [s.userId]);
  // A platform without a connected account is still available, as a reminder.
  const reminders = PLATFORMS.filter((p) => !connected.some((a) => a.platform === p)).map((platform): AccountRow =>
    ({ id: `reminder-${platform}`, platform, username: null, display_name: null, avatar_url: null, status: "active", mode: "reminder", profile: null }));
  return <Composer accounts={[...connected, ...reminders]} alertsOn={on} at={(await searchParams).at ?? null} />;
}
