import Link from "next/link";

import { SupplyBar } from "@/components/SupplyBar";
import { VestingChart } from "@/components/VestingChart";
import { amount, date, duration, explorer, percent, short } from "@/lib/format";
import { badgeThresholds, readLaunch } from "@/lib/server";
import type { AllocationView, LaunchView } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ policyId: string }> }) {
  const { policyId } = await params;
  return { title: `Lock check ${short(policyId, 6)} · Unrugged Launch` };
}

export default async function TrustPage({
  params,
  searchParams,
}: {
  params: Promise<{ policyId: string }>;
  searchParams: Promise<{ tx?: string }>;
}) {
  const { policyId } = await params;
  const { tx } = await searchParams;
  let result;
  try {
    result = await readLaunch(policyId.toLowerCase(), tx?.toLowerCase());
  } catch (e) {
    return (
      <div className="verdict wait" style={{ marginTop: 40 }}>
        <span className="verdict-icon">!</span>
        <div>
          <h1>Could not read the chain</h1>
          <p>{e instanceof Error ? e.message : String(e)}</p>
        </div>
      </div>
    );
  }

  if (result.status === "not-found") {
    return (
      <div style={{ marginTop: 40 }}>
        <div className="verdict wait">
          <span className="verdict-icon">…</span>
          <div>
            <h1>No token under this policy yet</h1>
            <p>
              If you just launched it, the indexer can take a minute to see the transaction. Refresh shortly.
            </p>
            <p className="mono small" style={{ marginTop: 8 }}>{policyId}</p>
          </div>
        </div>
      </div>
    );
  }

  if (result.status === "not-ours") {
    return (
      <div style={{ marginTop: 40 }}>
        <div className="verdict bad">
          <span className="verdict-icon">✗</span>
          <div>
            <h1>Not launched with Unrugged: no lock was enforced at mint</h1>
            <p>{result.reason}</p>
            <p>Nothing on this page applies to this token. Treat any claim of a locked team allocation as unverified.</p>
            <p className="mono small" style={{ marginTop: 8 }}>{policyId}</p>
          </div>
        </div>
      </div>
    );
  }

  return <Verified view={result} />;
}

function Verified({ view }: { view: LaunchView }) {
  const launchedAt = view.launchedAt ?? view.now;
  const lastEnd = Math.max(...view.allocations.map((a) => a.endTime));
  const t = badgeThresholds();
  return (
    <div style={{ marginTop: 32 }}>
      <div className="verdict ok">
        <span className="verdict-icon">✓</span>
        <div style={{ flex: 1 }}>
          <h1>
            {percent(view.totals.committed, view.supply)} of ${view.ticker} was locked at mint, enforced on-chain
          </h1>
          <p>
            The launch policy refused to mint unless every allocation below was locked in the same transaction. Fully
            vested by {date(lastEnd)}.
          </p>
        </div>
        {view.badge && (
          <span className="badge" title={`At least ${t.minLockedBps / 100}% locked for at least ${t.minDurationDays} days`}>
            ✓ Verified lock
          </span>
        )}
      </div>

      <div className="stats">
        <Stat label="Total supply" value={amount(view.supply)} sub={`$${view.ticker}`} />
        <Stat label="Still locked" value={percent(view.totals.locked, view.supply)} sub={amount(view.totals.locked)} />
        <Stat
          label="Left the lock"
          value={percent(view.totals.released, view.supply)}
          sub={`${amount(view.totals.released)} claimed`}
        />
        <Stat label="Never locked" value={percent(view.totals.unlocked, view.supply)} sub="free float + liquidity" />
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <SupplyBar
          supply={view.supply}
          locked={view.totals.locked}
          released={view.totals.released}
          unlocked={view.totals.unlocked}
        />
      </div>

      <h2 className="section-title">Allocations</h2>
      <div className="alloc-grid">
        {view.allocations.map((a) => (
          <Allocation key={a.index} a={a} view={view} launchedAt={launchedAt} />
        ))}
      </div>

      <h2 className="section-title">Who can move what, and when</h2>
      <div className="card">
        <ul className="rules" style={{ marginTop: 0 }}>
          <li>
            No one can mint more <b>${view.ticker}</b>. The policy is one-shot: it required spending one specific UTxO,
            which can never be spent again.
          </li>
          <li>
            Before each allocation&apos;s cliff ends, nobody can take any of it, the team included. A withdrawal before
            the schedule allows is rejected by the vesting contract.
          </li>
          <li>
            After the cliff, only the named beneficiary can claim, and only the part that has vested. The rest stays at the
            vesting script under the same terms.
          </li>
          <li>
            After an allocation&apos;s recovery time, the launch creator (key <span className="mono">{short(view.locker)}</span>)
            can take back whatever is still in that lock, including vested tokens nobody claimed.
          </li>
          <li>
            The {percent(view.totals.unlocked, view.supply)} that was never locked went to the creator&apos;s wallet at
            launch. Nothing here restricts it.
          </li>
        </ul>
      </div>

      <h2 className="section-title">Check it yourself</h2>
      <div className="card">
        <dl className="kv" style={{ marginTop: 0 }}>
          <dt>Policy id</dt>
          <dd>
            <a href={`${explorer}/policy/${view.policyId}`} target="_blank" rel="noreferrer">
              {view.policyId}
            </a>
          </dd>
          <dt>Launch transaction</dt>
          <dd>
            <a href={`${explorer}/tx/${view.launchTx}`} target="_blank" rel="noreferrer">
              {view.launchTx}
            </a>
            {view.launchedAt && <span className="muted"> · {date(view.launchedAt)}</span>}
          </dd>
          <dt>Vesting script</dt>
          <dd>
            <a href={`${explorer}/address/${view.vestingAddress}`} target="_blank" rel="noreferrer">
              {view.vestingAddress}
            </a>
          </dd>
          <dt>Launch creator</dt>
          <dd>{view.locker}</dd>
          <dt>How we checked</dt>
          <dd style={{ fontFamily: "var(--sans)" }}>
            The terms in the launch transaction&apos;s metadata were applied to the launch policy script and hashed. The
            result equals this token&apos;s policy id, so the chain enforced exactly these terms at mint. Locks are
            counted only where the vesting datum matches those terms. Data as JSON:{" "}
            <a href={`/api/token/${view.policyId}`}>/api/token/{short(view.policyId, 4)}</a>
          </dd>
        </dl>
      </div>
      <p className="small muted" style={{ marginTop: 16 }}>
        Chain time {date(view.now)}. <Link href="/claim">Beneficiaries claim here.</Link>
      </p>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="stat">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      <div className="sub">{sub}</div>
    </div>
  );
}

function Allocation({ a, view, launchedAt }: { a: AllocationView; view: LaunchView; launchedAt: number }) {
  const state =
    view.now < a.startTime
      ? `Cliff: nothing vests for ${duration(a.startTime - view.now)}`
      : view.now < a.endTime
        ? `Vesting: ${percent(a.vested, a.amount)} vested so far`
        : "Fully vested";
  return (
    <div className="card alloc">
      <div className="alloc-head">
        <h3>{a.label || `Allocation ${a.index + 1}`}</h3>
        <span className="mono">{percent(a.amount, view.supply)} of supply</span>
      </div>
      <div className="small muted">{state}</div>
      <VestingChart
        launchedAt={launchedAt}
        startTime={a.startTime}
        endTime={a.endTime}
        amount={BigInt(a.amount)}
        released={BigInt(a.released)}
        now={view.now}
      />
      <dl className="kv">
        <dt>Allocated</dt>
        <dd>{amount(a.amount)}</dd>
        <dt>Still locked</dt>
        <dd>{amount(a.locked)}</dd>
        <dt>Claimed</dt>
        <dd>{amount(a.released)}</dd>
        <dt>Claimable now</dt>
        <dd>{amount(a.claimable)}</dd>
        <dt>Cliff ends</dt>
        <dd>{date(a.startTime)}</dd>
        <dt>Fully vested</dt>
        <dd>{date(a.endTime)}</dd>
        <dt>Recoverable from</dt>
        <dd>{date(a.recoveryTime)}</dd>
        <dt>Beneficiary key</dt>
        <dd>{a.beneficiary}</dd>
      </dl>
      {a.locks.length === 0 && BigInt(a.released) < BigInt(a.amount) && (
        <p className="error">No lock UTxO found for this allocation: it was recovered or the indexer is behind.</p>
      )}
    </div>
  );
}
