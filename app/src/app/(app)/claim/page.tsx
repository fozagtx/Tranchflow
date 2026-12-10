import { ClaimList } from "@/components/ClaimList";

export const metadata = { title: "Claim vested tokens · Unrugged Launch" };

export default function ClaimPage() {
  return (
    <div>
      <header className="page-head">
        <p className="eyebrow">Claim</p>
        <h1>Claim what has vested</h1>
        <p>
          Your locked allocations, read from the vesting contract. You can claim only the part that has vested. Try to
          take more and the contract rejects it: the red button lets you see that happen.
        </p>
      </header>
      <ClaimList />
    </div>
  );
}
