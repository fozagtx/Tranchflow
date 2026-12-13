"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";

import { Icon, type IconName } from "@/components/Icon";
import { Wordmark } from "@/components/Mark";
import { WalletButton } from "@/components/WalletButton";
import { useWallet } from "@/lib/wallet";

type Item = { href: string; label: string; icon: IconName; match?: string[]; /** Label in the phone bar; absent = sidebar only. */ short?: string };

const ITEMS: Item[] = [
  { href: "/dashboard", label: "Dashboard", short: "Home", icon: "home" },
  { href: "/lock", label: "Lock tokens", short: "Lock", icon: "lock" },
  { href: "/vesting", label: "Vesting", short: "Vesting", icon: "vest" },
  { href: "/airdrop", label: "Airdrop", short: "Airdrop", icon: "drop" },
  { href: "/launch", label: "Mint a token", icon: "mint" },
  { href: "/launches", label: "All tokens", short: "Tokens", icon: "tokens", match: ["/launches", "/token"] },
  { href: "/claim", label: "Claim", short: "Claim", icon: "claim" },
];

const KEY = "tranchflow.sidebar";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  const { openGuide } = useWallet();
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => setCollapsed(localStorage.getItem(KEY) === "1"), []);

  const toggle = () =>
    setCollapsed((c) => {
      localStorage.setItem(KEY, c ? "0" : "1");
      return !c;
    });

  const current = ({ href, match }: Item) =>
    (match ?? [href]).some((m) => pathname === m || pathname.startsWith(m + "/")) ? ("page" as const) : undefined;

  return (
    <div className={`app${collapsed ? " app--collapsed" : ""}`}>
      <aside className="side">
        <div className="side-top">
          <Wordmark />
          <button className="side-toggle" onClick={toggle} aria-label={collapsed ? "Open sidebar" : "Close sidebar"}>
            <Icon name="collapse" size={18} />
          </button>
        </div>
        <nav className="side-nav" aria-label="App">
          {ITEMS.map((it) => (
            <Link key={it.href} href={it.href} className="side-link" aria-current={current(it)} aria-label={it.label} title={collapsed ? it.label : undefined}>
              <Icon name={it.icon} />
              <span>{it.label}</span>
            </Link>
          ))}
        </nav>
        <div className="side-foot">
          <button className="side-link" onClick={openGuide} aria-label="How it works" title={collapsed ? "How it works" : undefined}>
            <Icon name="help" />
            <span>How it works</span>
          </button>
          <WalletButton />
        </div>
      </aside>

      <div className="app-main">
        <header className="app-top">
          <Wordmark />
          <div>
            <button className="side-toggle" onClick={openGuide} aria-label="How it works" style={{ width: 44, height: 44 }}>
              <Icon name="help" />
            </button>
            <WalletButton />
          </div>
        </header>
        <main className="app-body">{children}</main>
        <footer className="app-foot">
          Test network: Cardano preprod. Locks use IOG&apos;s ContractsLibrary linear vesting contract, and every figure is
          read from the chain. Not financial advice.
        </footer>
      </div>

      <nav className="app-bar" aria-label="App">
        {ITEMS.filter((it) => it.short).map((it) => (
          <Link key={it.href} href={it.href} aria-current={current(it)}>
            <span>
              <Icon name={it.icon} />
            </span>
            {it.short}
          </Link>
        ))}
      </nav>
    </div>
  );
}
