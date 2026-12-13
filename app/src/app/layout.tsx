import type { Metadata } from "next";
import { Funnel_Display, Inter } from "next/font/google";
import { WalletProvider } from "@/lib/wallet";

import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const funnel = Funnel_Display({ variable: "--font-funnel", weight: "600", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Tranchflow",
  description: "Token locks, vesting and airdrops for Cardano native tokens, held by IOG's ContractsLibrary vesting contract, with a public proof page for every lock.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${inter.variable} ${funnel.variable}`}>
      <body>
        <WalletProvider>{children}</WalletProvider>
      </body>
    </html>
  );
}
