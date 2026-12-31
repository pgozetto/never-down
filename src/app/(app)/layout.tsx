import Link from "next/link";
import { signOut } from "../actions";
import { Nav } from "@/components/nav";
import { requirePage } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requirePage();
  return (
    <>
      <header className="top">
        <Link href="/" className="brand">Never Down</Link>
        <Nav />
        <form action={signOut}><button className="quiet">Sign out</button></form>
      </header>
      <main>{children}</main>
    </>
  );
}
