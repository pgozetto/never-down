import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { appUser, SCOPE } from "@/lib/apps";
import { allow } from "@/lib/db";
import { appUrl } from "@/lib/env";
import { toolsFor } from "@/lib/tools";

export const maxDuration = 240;
export const dynamic = "force-dynamic";

/** The address Claude talks to. Every request is checked and answered on its own; nothing is kept in between. */
export async function POST(req: Request) {
  const user = await appUser(req.headers.get("authorization"));
  if (!user) return Response.json({ error: "invalid_token" }, { status: 401, headers: {
    "WWW-Authenticate": `Bearer resource_metadata="${appUrl()}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"${req.headers.has("authorization") ? ', error="invalid_token"' : ""}` } });
  if (!(await allow(`mcp:${user}`, 120, 60))) return Response.json({ error: "Too many requests" }, { status: 429, headers: { "Retry-After": "60" } });
  const server = toolsFor(user);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  const res = await transport.handleRequest(req);
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}
const no = () => new Response(null, { status: 405, headers: { Allow: "POST" } });
export { no as GET, no as DELETE };
