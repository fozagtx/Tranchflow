import { LockForm } from "@/components/LockForm";

export const metadata = { title: "Vesting · Tranchflow" };

export default function Page() {
  return (
    <div>
      <header className="page-head">
        <p className="eyebrow">Vesting</p>
        <h1>Vest tokens to a team or investors</h1>
        <p>Give each recipient a cliff and a linear release. Up to 30 recipients per transaction; each one claims only what has vested.</p>
      </header>
      <LockForm kind="vesting" />
    </div>
  );
}
