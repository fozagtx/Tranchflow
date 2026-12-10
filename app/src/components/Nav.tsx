"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/launches", label: "Tokens" },
  { href: "/launch", label: "Mint" },
  { href: "/lock", label: "Lock" },
  { href: "/vesting", label: "Vesting" },
  { href: "/airdrop", label: "Airdrop" },
  { href: "/claim", label: "Claim" },
];

export function Nav() {
  const pathname = usePathname() ?? "/";
  return (
    <nav className="nav">
      {ITEMS.map((item) => {
        const active = item.href === "/launches" ? pathname.startsWith("/launches") || pathname.startsWith("/token") : pathname === item.href || pathname.startsWith(item.href + "/");
        return (
          <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
