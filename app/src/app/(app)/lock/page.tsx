import { LockForm } from "@/components/LockForm";

export const metadata = { title: "Token locks · Tranchflow" };

export default function Page() {
  return (
    <div>
      <header className="page-head">
        <p className="eyebrow">Token locks</p>
        <h1>Lock tokens until a date</h1>
        <p>Lock a dev wallet, treasury or LP tokens until a date you choose. Nothing moves before it, not even for you, and the lock gets a public page buyers can check.</p>
      </header>
      <LockForm kind="lock" />
    </div>
  );
}
