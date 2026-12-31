import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { MfaCode, MfaStart } from "@/components/auth";
import { readSession } from "@/lib/session";

export default async function Mfa() {
  const s = await readSession();
  if (s === "setup") return <MfaStart />;
  if (s !== "none") redirect("/");
  // Password accepted, code still missing: there is no session yet, only this short-lived marker.
  if (!(await cookies()).getAll().some((c) => c.name.endsWith("never-down.two_factor"))) redirect("/login");
  return <MfaCode />;
}
