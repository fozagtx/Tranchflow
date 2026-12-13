import type { Metadata } from "next";
import { Funnel_Display, Inter } from "next/font/google";
import { WalletProvider } from "@/lib/wallet";

import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const funnel = Funnel_Display({ variable: "--font-funnel", weight: "600", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Tranchflow: token launches buyers can trust",
  description: "Lock the team's tokens the moment you launch on Cardano. Early backers can still sell their position, and anyone can check every unlock date.",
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
