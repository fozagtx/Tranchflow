import { LaunchWizard } from "@/components/LaunchWizard";

export const metadata = { title: "Launch a token · Tranchflow" };

export default function LaunchPage() {
  return (
    <div>
      <header className="page-head">
        <p className="eyebrow">Launch</p>
        <h1>Launch a token with its allocations locked</h1>
        <p>
          One transaction mints the whole supply, pays the launch fee and locks each allocation in vesting. The launch
          policy rejects the mint if any lock is missing, so there is never a moment when these tokens sit unlocked. Tick “Tradable” on a share to give its owner date
          tokens they can sell before the unlock.
        </p>
      </header>
      <LaunchWizard />
    </div>
  );
}
