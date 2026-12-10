import { LaunchWizard } from "@/components/LaunchWizard";

export const metadata = { title: "Launch a token · Unrugged Launch" };

export default function LaunchPage() {
  return (
    <div style={{ marginTop: 40 }}>
      <h1 style={{ fontSize: 30, letterSpacing: "-0.02em", margin: "0 0 6px" }}>Launch a token with its allocations locked</h1>
      <p className="muted" style={{ marginTop: 0, maxWidth: 680 }}>
        One transaction mints the whole supply, pays the launch fee and locks each allocation in vesting. The launch
        policy rejects the mint if any lock is missing, so there is never a moment when these tokens sit unlocked.
      </p>
      <LaunchWizard />
    </div>
  );
}
