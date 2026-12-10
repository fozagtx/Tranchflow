"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";

import { Mark } from "@/components/Mark";
import { WalletButton } from "@/components/WalletButton";
import { useWallet } from "@/lib/wallet";

const I = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z",
  tokens: "M4 6h16M4 12h16M4 18h10",
  mint: "M12 3v18M3 12h18",
  lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  vest: "M3 20h4v-5h4v-5h4V5h6",
  drop: "M12 3c3.5 4.5 6 7.8 6 11a6 6 0 0 1-12 0c0-3.2 2.5-6.5 6-11z",
  claim: "M4 13l5 5L20 7",
  help: "M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01",
  collapse: "M15 6l-6 6 6 6",
};

function Icon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

const GROUPS: { title: string; items: { href: string; label: string; icon: string; match?: string[] }[] }[] = [
  { title: "", items: [{ href: "/dashboard", label: "Dashboard", icon: I.home }] },
  {
    title: "Create",
    items: [
      { href: "/lock", label: "Token lock", icon: I.lock },
      { href: "/vesting", label: "Vesting", icon: I.vest },
      { href: "/airdrop", label: "Airdrop", icon: I.drop },
      { href: "/launch", label: "Mint a token", icon: I.mint },
    ],
  },
  {
    title: "Explore",
    items: [
      { href: "/launches", label: "Tokens", icon: I.tokens, match: ["/launches", "/token"] },
      { href: "/claim", label: "Claim", icon: I.claim },
    ],
  },
];

const TITLES: [string, string][] = [
  ["/dashboard", "Dashboard"],
  ["/lock", "Token lock"],
  ["/vesting", "Vesting"],
  ["/airdrop", "Airdrop"],
  ["/launch", "Mint a token"],
  ["/launches", "Tokens"],
  ["/token", "Token"],
  ["/claim", "Claim"],
];

const KEY = "tranchflow.sidebar";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  const { openGuide } = useWallet();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => setCollapsed(localStorage.getItem(KEY) === "1"), []);
  useEffect(() => setMobileOpen(false), [pathname]);

  const toggle = () => {
    if (window.matchMedia("(max-width: 880px)").matches) return setMobileOpen((o) => !o);
    setCollapsed((c) => {
      localStorage.setItem(KEY, c ? "0" : "1");
      return !c;
    });
  };

  const isActive = (href: string, match?: string[]) =>
    (match ?? [href]).some((m) => pathname === m || pathname.startsWith(m + "/"));
  const title = TITLES.find(([p]) => pathname === p || pathname.startsWith(p + "/"))?.[1] ?? "Tranchflow";

  return (
    <div className={`app${collapsed ? " app--collapsed" : ""}${mobileOpen ? " app--mobile-open" : ""}`}>
      <aside className="side" aria-label="Main">
        <div className="side-top">
          <Link href="/" className="side-brand" aria-label="Tranchflow home">
            <Mark size={22} />
            <span>Tranchflow</span>
          </Link>
          <button className="side-toggle" onClick={toggle} aria-label={collapsed ? "Open sidebar" : "Close sidebar"} title={collapsed ? "Open sidebar" : "Close sidebar"}>
            <Icon d={I.collapse} />
          </button>
        </div>

        <nav className="side-nav">
          {GROUPS.map((g) => (
            <div key={g.title} className="side-group">
              {g.title && <p className="side-label">{g.title}</p>}
              {g.items.map((it) => (
                <Link
                  key={it.href}
                  href={it.href}
                  className="side-link"
                  aria-current={isActive(it.href, it.match) ? "page" : undefined}
                  title={collapsed ? it.label : undefined}
                >
                  <Icon d={it.icon} />
                  <span>{it.label}</span>
                </Link>
              ))}
            </div>
          ))}
        </nav>

        <div className="side-foot">
          <button className="side-link" onClick={openGuide} title={collapsed ? "How it works" : undefined}>
            <Icon d={I.help} />
            <span>How it works</span>
          </button>
          <div className="side-net">
            <span className="side-net-dot" />
            <span>Cardano preprod</span>
          </div>
        </div>
      </aside>
      <div className="side-scrim" onClick={() => setMobileOpen(false)} aria-hidden />

      <div className="app-main">
        <header className="app-top">
          <button className="side-toggle side-toggle--top" onClick={toggle} aria-label="Toggle sidebar">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
              <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
              <path d="M9.5 4.5v15" />
            </svg>
          </button>
          <h1 className="app-title">{title}</h1>
          <WalletButton />
        </header>
        <main className="app-body">{children}</main>
        <footer className="app-foot">
          Locks use IOG&apos;s ContractsLibrary linear vesting contract. Every figure is read from the chain. Test
          network software: not financial advice.
        </footer>
      </div>
    </div>
  );
}
