import { redirect } from "next/navigation";
import { AuthForms } from "@/components/auth";
import { readSession } from "@/lib/session";

type Query = { error?: string; confirmed?: string; changed?: string };
export default async function Login({ searchParams }: { searchParams: Promise<Query> }) {
  if ((await readSession()) !== "none") redirect("/");
  const q = await searchParams;
  return <AuthForms notice={
    q.error === "link" ? { error: "That link expired or was already used." }
      : q.error === "code" ? { error: "That code was already used. Sign in again with the next one." }
      : q.error ? { error: "Please sign in again." }
      : q.confirmed ? { info: "Email confirmed. You can sign in now." }
      : q.changed ? { info: "Password changed. You can sign in now." } : {}} />;
}
