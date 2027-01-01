"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

// The icons show on phones, where this becomes the bar at the bottom of the screen.
const LINKS = [
  ["/", "Calendar", "M4 9h16M8 3v4M16 3v4M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z"],
  ["/new", "New post", "M12 5v14M5 12h14"],
  ["/dm", "Auto DM", "M20 4H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h3v4l5-4h8a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1ZM8 10.5h.01M12 10.5h.01M16 10.5h.01"],
  ["/accounts", "Accounts", "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 20.5c.8-3.6 4-5.5 8-5.5s7.2 1.9 8 5.5"],
  ["/security", "Security", "M12 3l8 3v6c0 4.5-3.2 7.7-8 9-4.8-1.3-8-4.5-8-9V6l8-3ZM9 12l2.2 2.2L15.2 10"],
];
export function Nav() {
  const path = usePathname();
  return <nav aria-label="Main" className="tabs">{LINKS.map(([href, label, icon]) =>
    <Link key={href} href={href} className={href === "/new" ? "new" : undefined} aria-current={path === href ? "page" : undefined}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg>{label}</Link>)}</nav>;
}
