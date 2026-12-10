import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import Link from "next/link";

import { WalletButton } from "@/components/WalletButton";
import { WalletProvider } from "@/lib/wallet";

import "./globals.css";

const sans = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-sans" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "Unrugged Launch",
  description: "Token launches where the team allocation is locked in vesting at mint. Check the lock before you buy.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>
        <WalletProvider>
          <header className="top">
            <div className="shell">
              <Link href="/" className="brand">
                <span className="brand-mark">✓</span> Unrugged Launch
              </Link>
              <nav className="nav">
                <Link href="/launch">Launch a token</Link>
                <Link href="/claim">Claim</Link>
              </nav>
              <div className="spacer" />
              <span className="net">preprod</span>
              <WalletButton />
            </div>
          </header>
          <main className="shell">{children}</main>
          <footer className="footer">
            <div className="shell" style={{ padding: 0 }}>
              Locks use IOG&apos;s ContractsLibrary linear vesting contract. Every figure on a trust page is read
              from the chain. Pre-release software on a test network: not financial advice.
            </div>
          </footer>
        </WalletProvider>
      </body>
    </html>
  );
}
