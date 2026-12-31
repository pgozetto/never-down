/**
 * Neon Function: called every minute by a Neon schedule trigger, it wakes the publisher on Vercel.
 * Needs two variables on the function: APP_URL and CRON_SECRET.
 */
const timer = {
  async fetch(request: Request): Promise<Response> {
    // Neon strips X-Neon-* headers sent by outsiders, so this proves the call came from the schedule.
    if (!request.headers.get("x-neon-trigger-invocation-id")) return new Response(null, { status: 401 });
    try {
      const res = await fetch(`${process.env.APP_URL}/api/cron/publish`, {
        method: "POST", headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` }, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) console.error("publisher answered", res.status);
      return Response.json({ status: res.status });
    } catch (e) {
      // A long upload keeps running on Vercel after we stop waiting. The next minute checks again anyway.
      if (e instanceof Error && e.name === "TimeoutError") return Response.json({ status: "running" });
      console.error("publisher unreachable", e instanceof Error ? e.message : "unknown");
      return Response.json({ status: "unreachable" });
    }
  },
};
export default timer;
