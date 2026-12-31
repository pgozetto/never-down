import { Accounts } from "@/components/accounts";
import { readAs } from "@/lib/db";
import { connectors } from "@/lib/platforms";
import { PLATFORMS, PLATFORM_NAME, type AccountRow, type Platform } from "@/lib/schema";
import { requirePage } from "@/lib/session";

export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ connected?: string; error?: string }> }) {
  const s = await requirePage();
  const q = await searchParams;
  const data = await readAs<AccountRow>(s.userId, "select id, platform, username, display_name, avatar_url, status from social_accounts where status <> 'disconnected' order by created_at");
  const name = PLATFORM_NAME[q.connected as Platform];
  return (
    <Accounts accounts={data}
      ready={PLATFORMS.filter((p) => connectors[p].configured())}
      notice={q.error ? { bad: true, text: q.error.slice(0, 300) } : name ? { bad: false, text: `${name} is connected.` } : null} />
  );
}
