import Link from "next/link";

import { SupplyBar } from "@/components/SupplyBar";
import { VestingChart } from "@/components/VestingChart";
import { amount, date, duration, explorer, percent, short } from "@/lib/format";
import { badgeThresholds, chainNow, locksOfPolicy, readLaunch } from "@/lib/server";
import { LocksTable } from "@/components/LocksTable";
import { TrancheList } from "@/components/TrancheList";
import type { AllocationView, LaunchView, LockRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ policyId: string }> }) {
  const { policyId } = await params;
  return { title: `Token ${short(policyId, 6)} · Tranchflow` };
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

  const pid = policyId.toLowerCase();
  const [locks, now] = await Promise.all([
    locksOfPolicy(pid, result.status === "verified" ? result.launchTx : undefined).catch(() => [] as LockRow[]),
    chainNow(),
  ]);

  if (result.status !== "verified" && locks.length > 0) {
    return <LockedToken policyId={pid} locks={locks} now={now} />;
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
            <h1>No locks on this token</h1>
            <p>{result.reason}</p>
            <p>
              It was not minted with Tranchflow, and nothing of it sits in a Tranchflow lock. Treat any claim of a locked team
              allocation as unverified.
            </p>
            <p className="mono small" style={{ marginTop: 8 }}>{policyId}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <Verified view={result} />
      <h2 className="section-title">Every lock on this token</h2>
      <LocksTable locks={locks} now={now} />
    </>
  );
}

/** A token not minted here that still has tokens in Tranchflow locks. */
function LockedToken({ policyId, locks, now }: { policyId: string; locks: LockRow[]; now: number }) {
  const sum = (f: (l: LockRow) => string) => locks.reduce((s, l) => s + BigInt(f(l)), 0n);
  const remaining = sum((l) => l.remaining);
  const claimable = sum((l) => l.claimable);
  const upcoming = locks.filter((l) => l.endTime > now).map((l) => (l.startTime > now ? l.startTime : l.endTime));
  const lastEnd = Math.max(...locks.map((l) => l.endTime));
  const ticker = locks[0]!.ticker;
  return (
    <div style={{ marginTop: 40 }}>
      <div className="verdict ok">
        <span className="verdict-icon">✓</span>
        <div>
          <h1>
            {amount(remaining)} ${ticker} locked in {locks.length} lock{locks.length === 1 ? "" : "s"}
          </h1>
          <p>
            Held by IOG&apos;s ContractsLibrary vesting contract, which releases them only on the schedules below.
            Locks run until {date(lastEnd)}.
          </p>
        </div>
      </div>
      <div className="stats">
        <div className="stat">
          <div className="label">Still locked</div>
          <div className="value">{amount(remaining)}</div>
          <div className="sub">${ticker}</div>
        </div>
        <div className="stat">
          <div className="label">Locks</div>
          <div className="value">{locks.length}</div>
          <div className="sub">{new Set(locks.map((l) => l.beneficiary)).size} recipients</div>
        </div>
        <div className="stat">
          <div className="label">Claimable now</div>
          <div className="value">{amount(claimable)}</div>
          <div className="sub">by their recipients</div>
        </div>
        <div className="stat">
          <div className="label">Next unlock</div>
          <div className="value" style={{ fontSize: 18 }}>{upcoming.length ? date(Math.min(...upcoming)).split(",")[0] : "–"}</div>
          <div className="sub">{upcoming.length ? date(Math.min(...upcoming)).split(", ")[1] : "all unlocked"}</div>
        </div>
      </div>
      <h2 className="section-title">Every lock on this token</h2>
      <LocksTable locks={locks} now={now} />
      <p className="small muted" style={{ marginTop: 14 }}>
        This token was not minted with Tranchflow, so its total supply and any unlocked team tokens are not shown here.
        Policy <span className="mono">{policyId}</span>.
      </p>
    </div>
  );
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

      {view.tranches.length > 0 && (
        <>
          <h2 className="section-title">Tradable tranche tokens</h2>
          <TrancheList tranches={view.tranches} now={view.now} />
        </>
      )}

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
          {view.tranches.length > 0 && (
            <li>
              Tradable allocations are locked behind a redeem script, not a person. Their beneficiary got one tranche
              token per locked token at mint. From each unlock day, whoever holds that day&apos;s tranche token can burn it
              for the same number of real tokens; nobody can take them any other way, the creator included.
            </li>
          )}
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
        <h3>
          {a.label || `Allocation ${a.index + 1}`}
          {a.tradable && (
            <span className="pill" style={{ marginLeft: 8 }}>
              Tradable
            </span>
          )}
          {a.team && (
            <span className="pill" style={{ marginLeft: 8 }}>
              Team
            </span>
          )}
        </h3>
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
