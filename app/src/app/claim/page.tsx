import { ClaimList } from "@/components/ClaimList";

export const metadata = { title: "Claim vested tokens · Unrugged Launch" };

export default function ClaimPage() {
  return (
    <div style={{ marginTop: 40 }}>
      <h1 style={{ fontSize: 30, letterSpacing: "-0.02em", margin: "0 0 6px" }}>Claim what has vested</h1>
      <p className="muted" style={{ marginTop: 0, maxWidth: 680 }}>
        Your locked allocations, read from the vesting contract. You can claim only the part that has vested. Try to take
        more and the contract rejects it: the red button lets you see that happen.
      </p>
      <ClaimList />
    </div>
  );
}
