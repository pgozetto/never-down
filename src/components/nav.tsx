"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [["/", "Calendar"], ["/new", "New post"], ["/accounts", "Accounts"], ["/security", "Security"]];
export function Nav() {
  const path = usePathname();
  return <nav aria-label="Main">{LINKS.map(([href, label]) =>
    <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>{label}</Link>)}</nav>;
}
