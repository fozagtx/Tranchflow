import type { Metadata } from "next";
import { Funnel_Display, Inter } from "next/font/google";
import { WalletProvider } from "@/lib/wallet";

import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const funnel = Funnel_Display({ variable: "--font-funnel", weight: "600", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Tranchflow",
  description: "Launch a Cardano token with the team and backers locked. The team waits for its dates; backers can sell their share before it unlocks, and the buyer swaps it for the real tokens on the day.",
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
