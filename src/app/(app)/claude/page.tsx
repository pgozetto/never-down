import { ClaudePage, type Connection } from "@/components/claude";
import { mcpUrl } from "@/lib/apps";
import { readAs } from "@/lib/db";
import { requirePage } from "@/lib/session";

export default async function Claude() {
  const s = await requirePage();
  return <ClaudePage address={mcpUrl()} connections={await readAs<Connection>(s.userId,
    "select id, name, created_at, last_used_at from app_connections order by created_at")} />;
}
