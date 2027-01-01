import { signOut } from "../../actions";
import { PasswordForm } from "@/components/auth";
import { LocalTime } from "@/components/time";
import { readAs } from "@/lib/db";
import { PLATFORM_NAME, type Platform } from "@/lib/schema";
import { requirePage } from "@/lib/session";

const LABEL: Record<string, string> = {
  login: "Signed in", "login.backup": "Signed in with a backup code", "password.changed": "Password changed",
  "account.connected": "Account connected", "account.disconnected": "Account disconnected",
  "app.connected": "App connected", "app.disconnected": "App disconnected", "app.did": "Claude",
  "dm.created": "Auto DM created", "dm.changed": "Auto DM changed", "dm.on": "Auto DM turned on", "dm.off": "Auto DM turned off", "dm.deleted": "Auto DM deleted",
  "post.scheduled": "Post scheduled", "post.reschedule": "Post moved", "post.cancel": "Post cancelled",
  "post.retry": "Post sent again", "post.mark_published": "Marked as published",
  "publish.published": "Published", "publish.ready": "Time to post", "alerts.on": "Alerts turned on", "alerts.off": "Alerts turned off", "publish.failed": "Publishing failed", "publish.needs_review": "Needs your check",
};
type Row = { id: string; action: string; detail: { platform?: Platform; title?: string; error?: string }; created_at: string };

export default async function Security() {
  const s = await requirePage();
  const data = await readAs<Row>(s.userId, "select id, action, detail, created_at from audit_log order by id desc limit 100");
  return (
    <div className="narrow">
      <h1>Security</h1>
      <p>Signed in as {s.email}. Two-step login is on.</p>
      <section className="account"><h2>Password</h2><PasswordForm /></section>
      <section className="account"><h2>Devices</h2><p className="muted">Use this if you lost a phone or used a shared computer.</p><form action={signOut}><input type="hidden" name="everywhere" value="1" />
        <button className="secondary">Sign out on every device</button></form></section>
      <section className="account"><h2>Activity</h2>
      <ul className="log">
        {data.map((r) => (
          <li key={r.id}>
            <span><strong>{LABEL[r.action] ?? r.action}</strong>{" "}
              {[r.detail.platform && PLATFORM_NAME[r.detail.platform], r.detail.title, r.detail.error].filter(Boolean).join(", ")}</span>
            <LocalTime iso={r.created_at} />
          </li>
        ))}
      </ul></section>
    </div>
  );
}
