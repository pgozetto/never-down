import { exchange, GrantError } from "@/lib/apps";

const headers = { "Cache-Control": "no-store" };
export async function POST(req: Request) {
  try {
    return Response.json(await exchange(new URLSearchParams(await req.text())), { headers });
  } catch (e) {
    if (e instanceof GrantError) return Response.json({ error: e.message }, { status: 400, headers });
    console.error("token request failed", e instanceof Error ? e.message : "unknown");
    return Response.json({ error: "server_error" }, { status: 500, headers });
  }
}
