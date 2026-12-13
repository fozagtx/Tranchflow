import { Suspense } from "react";

import { Dashboard } from "@/components/Dashboard";
import { LockedTokensTable } from "@/components/LockedTokensTable";
import { launchedTokens } from "@/lib/server";

export const metadata = { title: "Dashboard · Tranchflow" };
export const dynamic = "force-dynamic";

async function Tokens() {
  const tokens = await launchedTokens().catch(() => null);
  if (!tokens) return <p className="card dash-empty">The chain can&apos;t be read right now. Try again in a minute.</p>;
  return <LockedTokensTable tokens={tokens.slice(0, 6)} />;
}

export default function DashboardPage() {
  return (
    <Dashboard>
      <Suspense fallback={<p className="card dash-empty">Reading the chain…</p>}>
        <Tokens />
      </Suspense>
    </Dashboard>
  );
}
