import Link from "next/link";

import { Catalog } from "@/components/Catalog";
import { LockedTokensTable } from "@/components/LockedTokensTable";
import { catalog, lockedTokens } from "@/lib/server";
import type { LaunchView } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function Home() {
  let launches: LaunchView[] = [];
  let locked: Awaited<ReturnType<typeof lockedTokens>> = [];
  let error: string | null = null;
  try {
    [launches, locked] = await Promise.all([catalog(), lockedTokens()]);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const vesting = launches.filter((l) => l.allocations.some((a) => l.now < a.endTime)).length;
  const badged = launches.filter((l) => l.badge).length;
  const avgLocked = launches.length
    ? launches.reduce((s, l) => s + Number((BigInt(l.totals.committed) * 10000n) / BigInt(l.supply)), 0) /
      launches.length /
      100
    : 0;

  return (
    <>
      <header className="page-head catalog-head">
        <div>
          <p className="eyebrow">Token dashboard</p>
          <h1>Tokens</h1>
          <p>
            Every token with tokens held by Tranchflow: minted here with locked allocations, or locked, vested and airdropped
            afterwards. Open one to see each lock, its schedule and what can be claimed.
          </p>
        </div>
        <Link href="/launch" className="btn">
          Mint a token
        </Link>
      </header>

      <div className="stats" style={{ marginTop: 0, marginBottom: 16 }}>
        <div className="stat">
          <div className="label">Launches</div>
          <div className="value">{launches.length}</div>
          <div className="sub">all verified on chain</div>
        </div>
        <div className="stat">
          <div className="label">Still vesting</div>
          <div className="value">{vesting}</div>
          <div className="sub">locks not fully vested</div>
        </div>
        <div className="stat">
          <div className="label">Verified lock badge</div>
          <div className="value">{badged}</div>
          <div className="sub">≥50% locked, ≥180 days</div>
        </div>
        <div className="stat">
          <div className="label">Avg. locked at mint</div>
          <div className="value">{avgLocked.toFixed(1)}%</div>
          <div className="sub">of supply</div>
        </div>
      </div>

      {error && <p className="error">{error}</p>}
      <h2 className="section-title">Minted with Tranchflow</h2>
      <Catalog launches={launches} linkTx={!!process.env.INDEXER_URL} />

      <h2 className="section-title">All locked tokens</h2>
      <LockedTokensTable
        tokens={locked.map((t) => {
          const launch = launches.find((l) => l.policyId === t.policyId);
          return { ...t, mintedHere: !!launch, hint: process.env.INDEXER_URL ? launch?.launchTx : undefined };
        })}
      />
    </>
  );
}
