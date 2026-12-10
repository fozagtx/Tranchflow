import { LockForm } from "@/components/LockForm";

export const metadata = { title: "Airdrops · Tranchflow" };

export default function Page() {
  return (
    <div>
      <header className="page-head">
        <p className="eyebrow">Airdrops</p>
        <h1>Airdrop to a list of wallets</h1>
        <p>Paste addresses and amounts. Every recipient gets a claim at the vesting contract, instant or vested over time. Large lists go out in batches of 30.</p>
      </header>
      <LockForm kind="airdrop" />
    </div>
  );
}
