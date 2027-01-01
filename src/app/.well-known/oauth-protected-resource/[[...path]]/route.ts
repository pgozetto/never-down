import { mcpUrl, SCOPE } from "@/lib/apps";
import { appUrl } from "@/lib/env";

export const dynamic = "force-dynamic";
export const GET = () => Response.json({
  resource: mcpUrl(), resource_name: "Never Down", authorization_servers: [appUrl()], scopes_supported: [SCOPE], bearer_methods_supported: ["header"] });
