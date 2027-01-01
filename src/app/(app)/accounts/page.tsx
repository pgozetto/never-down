import { Accounts } from "@/components/accounts";
import { safeEqual, signText } from "@/lib/crypto";
import { readAs } from "@/lib/db";
import { connectors } from "@/lib/platforms";
import { pushKeys } from "@/lib/push";
import { PLATFORMS, PLATFORM_NAME, type AccountRow, type Platform } from "@/lib/schema";
import { requirePage } from "@/lib/session";

export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ connected?: string; error?: string; sig?: string; scheduled?: string }> }) {
  const s = await requirePage();
  const q = await searchParams;
  const data = await readAs<AccountRow>(s.userId, "select id, platform, username, display_name, avatar_url, status, mode, profile from social_accounts where mode <> 'reminder' and status <> 'disconnected' order by created_at");
  const name = PLATFORM_NAME[q.connected as Platform];
  return (
    <Accounts pushKey={pushKeys().publicKey} accounts={data}
      draftPlatforms={PLATFORMS.filter((p) => connectors[p].mode?.() === "draft")}
      ready={PLATFORMS.filter((p) => connectors[p].configured())}
      notice={typeof q.error === "string" && typeof q.sig === "string" && safeEqual(q.sig, signText(q.error)) ? { bad: true, text: q.error.slice(0, 300) } : name ? { bad: false, text: `${name} is connected.` } : q.scheduled ? { bad: false, text: "Scheduled. One thing left: turn on alerts on your phone, so we can tell you when it is time." } : null} />
  );
}
