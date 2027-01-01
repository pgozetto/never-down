import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ConnectForm } from "@/components/claude";
import { Wheel } from "@/components/wheel";
import { ASK_COOKIE, readAsk } from "@/lib/apps";
import { readSession } from "@/lib/session";

/** The question "may Claude use Never Down?", after the normal two-step login. */
export default async function Connect({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const r = readAsk((await cookies()).get(ASK_COOKIE)?.value);
  const failed = (await searchParams).error || !r;
  if (!failed) {
    const s = await readSession();
    if (s === "none") redirect("/login");
    if (s === "setup") redirect("/mfa");
    return (
      <div className="gate">
        <p className="brand"><Wheel size={56} look="tile" />Never Down</p>
        <h1>Connect {r.name}?</h1>
        <p>Signed in as {typeof s === "string" ? "" : s.email}.</p>
        <p><b>{r.name} will be able to</b></p>
        <ul><li>See your accounts and your calendar</li><li>Add videos</li><li>Schedule, move and cancel posts</li></ul>
        <p><b>It can never</b></p>
        <ul><li>See your passwords or platform logins</li><li>Connect or disconnect accounts</li><li>Change your Auto DMs or security</li></ul>
        <ConnectForm challenge={r.ask.code_challenge} />
        <small>The answer goes to {new URL(r.ask.redirect_uri).host}. You can disconnect it at any time on the Claude page.</small>
      </div>
    );
  }
  return (
    <div className="gate">
      <p className="brand"><Wheel size={56} look="tile" />Never Down</p>
      <h1>This did not work</h1>
      <p>Only Claude can connect to Never Down, and each request lasts 15 minutes. Go back to Claude and press Connect again.</p>
      <a href="/">Go to Never Down</a>
    </div>
  );
}
