import Link from "next/link";
import { Wheel } from "@/components/wheel";

/** Pages anyone can read without an account. The platforms check them when they review the app. */
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="top">
        <Link href="/welcome" className="brand"><Wheel size={34} look="light" />Never Down</Link>
        <nav aria-label="Main"><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/login">Sign in</Link></nav>
      </header>
      <main><div className="narrow">{children}</div></main>
    </>
  );
}
