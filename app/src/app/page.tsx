import Link from "next/link";

import { TokenSearch } from "@/components/TokenSearch";
import { amount, short } from "@/lib/format";
import { listLaunches } from "@/lib/server";

export const dynamic = "force-dynamic";

const pct = (bps: number) => `${(bps / 100).toFixed(bps % 100 ? 1 : 0)}%`;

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
        <div>
          <p className="eyebrow rise">Token launches on Cardano, locks enforced at mint</p>
          <h1 className="rise d1">Check the lock before you buy.</h1>
          <p className="lead rise d2">
            Unrugged Launch mints a token and locks the team and advisor allocations in vesting in the same
            transaction. The chain refuses the mint otherwise. Every launch gets a page anyone can check.
          </p>
          <div className="actions rise d3">
            <Link className="btn" href="/launch">
              Launch a token
            </Link>
            <a className="btn ghost" href="#how">
              See how it works
            </a>
          </div>
          <div className="rise d3">
            <TokenSearch />
          </div>
        </div>

        <div className="sheet rise d2">
          <div className="sheet-head">
            <span className="sheet-title">Recent launches</span>
            <span className="pill good">Read from chain</span>
          </div>
          {error && <p className="error">{error}</p>}
          {!error && launches.length === 0 && (
            <p className="muted small" style={{ margin: "18px 0 4px" }}>
              No launches yet. The first one shows up here a few seconds after its transaction lands.
            </p>
          )}
          {launches.slice(0, 5).map((l) => (
            <Link key={l.policyId} href={`/token/${l.policyId}`} className="sheet-row" style={{ textDecoration: "none" }}>
              <div>
                <div className="sheet-name">
                  <span className="dot" style={{ background: "var(--green)" }} />${l.ticker}
                </div>
                <div className="sheet-meta">
                  {amount(l.supply)} supply · {short(l.policyId, 5)}
                </div>
              </div>
              <div className="sheet-figure">
                {pct(l.lockedBps)}
                <small>locked at mint</small>
              </div>
            </Link>
          ))}
          <div className="sheet-foot">
            <span>Verified against the policy id</span>
            <span>preprod</span>
          </div>
        </div>
      </section>

      <section id="how">
        <div className="section-head">
          <h2>Three steps, one transaction</h2>
          <p>
            The lock is not a promise in a tweet. It is a rule in the minting policy, and the token&apos;s policy id is a
            hash of its own vesting terms.
          </p>
        </div>
        <div className="bento">
          <div className="cell">
            <span className="step">01 · LAUNCH</span>
            <div className="big">Set the split</div>
            <p>Supply plus up to four allocations, each with a beneficiary, a cliff and a vesting period.</p>
          </div>
          <div className="cell">
            <span className="step">02 · MINT</span>
            <div className="big">Mint and lock together</div>
            <p>One signature mints, pays the launch fee and locks every allocation. A missing lock fails the mint.</p>
          </div>
          <div className="cell">
            <span className="step">03 · PROVE</span>
            <div className="big">Share one link</div>
            <p>Buyers paste the policy id and see what is locked, what was claimed and who can claim next.</p>
          </div>
          <div className="cell">
            <div className="big">One-shot supply</div>
            <p>The policy spends a single seed UTxO. No one can mint more, ever.</p>
          </div>
          <div className="cell">
            <div className="big">Early exits fail</div>
            <p>A withdrawal before the schedule allows is rejected by the vesting contract, the team included.</p>
          </div>
          <div className="cell">
            <div className="big">Fakes show red</div>
            <p>Tokens not launched here, or with terms that do not hash to their policy id, are marked as such.</p>
          </div>
        </div>
      </section>
    </>
  );
}
