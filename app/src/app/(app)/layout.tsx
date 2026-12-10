import Link from "next/link";

import { Mark } from "@/components/Mark";
import { Nav } from "@/components/Nav";
import { WalletButton } from "@/components/WalletButton";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="top">
        <div className="shell">
          <Link href="/" className="brand" aria-label="Unrugged Launch home">
            <Mark size={22} /> Unrugged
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
    </>
  );
}
