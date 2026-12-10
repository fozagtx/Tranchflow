import Link from "next/link";

import { TokenSearch } from "@/components/TokenSearch";
import { amount, short } from "@/lib/format";
import { listLaunches } from "@/lib/server";

export const dynamic = "force-dynamic";

export default async function Home() {
  let launches: Awaited<ReturnType<typeof listLaunches>> = [];
  let error: string | null = null;
  try {
    launches = await listLaunches();
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  return (
    <>
      <section className="hero">
        <h1>Check the lock before you buy.</h1>
        <p>
          Unrugged Launch mints a token and locks the team and advisor allocations in vesting in the same transaction.
          The chain refuses the mint otherwise. Every launch gets a page anyone can check.
        </p>
        <TokenSearch />
        <p className="small muted" style={{ marginTop: 14 }}>
          Launching a token? <Link href="/launch">Start the wizard</Link>: one transaction, one link that proves your lock.
        </p>
      </section>

      <h2 className="section-title">Recent launches</h2>
      <div className="card" style={{ padding: 0 }}>
        {error && <p className="error" style={{ padding: 16 }}>{error}</p>}
        {!error && launches.length === 0 && <p className="muted" style={{ padding: 16, margin: 0 }}>No launches yet.</p>}
        {launches.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>Token</th>
                <th>Supply</th>
                <th>Locked at mint</th>
                <th>Policy id</th>
              </tr>
            </thead>
            <tbody>
              {launches.map((l) => (
                <tr key={l.policyId}>
                  <td>
                    <Link href={`/token/${l.policyId}`}><b>${l.ticker}</b></Link>
                  </td>
                  <td className="mono">{amount(l.supply)}</td>
                  <td className="mono">{(l.lockedBps / 100).toFixed(l.lockedBps % 100 ? 2 : 0)}%</td>
                  <td className="mono small">
                    <Link href={`/token/${l.policyId}`}>{short(l.policyId)}</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <h2 className="section-title">How it works</h2>
      <div className="alloc-grid">
        <div className="card">
          <h3 style={{ marginTop: 0 }}>For teams</h3>
          <p className="muted" style={{ marginBottom: 0 }}>
            Set the supply and up to four locked allocations, each with a beneficiary, a cliff and a vesting period. One
            signature mints, pays the launch fee and locks them. You never hold those tokens unlocked, so you can prove you
            cannot dump them.
          </p>
        </div>
        <div className="card" style={{ marginTop: 0 }}>
          <h3 style={{ marginTop: 0 }}>For buyers</h3>
          <p className="muted" style={{ marginBottom: 0 }}>
            Paste a policy id. If the token was not launched here, the page says so in red. If it was, you see what is
            locked, what has been claimed, who can claim next, and when, all read from the chain.
          </p>
        </div>
      </div>
    </>
  );
}
