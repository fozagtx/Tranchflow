"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/launches", label: "Launches" },
  { href: "/launch", label: "Launch" },
  { href: "/claim", label: "Claim" },
];

export function Nav() {
  const pathname = usePathname() ?? "/";
  return (
    <nav className="nav">
      {ITEMS.map((item) => {
        const active = item.href === "/launches" ? pathname.startsWith("/launches") || pathname.startsWith("/token") : pathname.startsWith(item.href);
        return (
          <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
