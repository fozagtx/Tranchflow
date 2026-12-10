import type { Metadata } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import Link from "next/link";

import { Nav } from "@/components/Nav";
import { WalletButton } from "@/components/WalletButton";
import { WalletProvider } from "@/lib/wallet";

import "./globals.css";

const sans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const display = Instrument_Serif({ variable: "--font-display", weight: "400", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Unrugged Launch",
  description: "Token launches where the team allocation is locked in vesting at mint. Check the lock before you buy.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable} ${display.variable}`}>
      <body>
        <WalletProvider>
          <header className="top">
            <div className="shell">
              <Link href="/" className="brand" aria-label="Unrugged Launch home">
                <span className="brand-mark">✓</span> Unrugged
              </Link>
              <Nav />
              <span className="net">preprod</span>
              <WalletButton />
            </div>
          </header>
          <main className="shell">{children}</main>
          <footer className="footer">
            <div className="shell">
              Locks use IOG&apos;s ContractsLibrary linear vesting contract. Every figure on a trust page is read from
              the chain. Test network software: not financial advice.
            </div>
          </footer>
        </WalletProvider>
      </body>
    </html>
  );
}
