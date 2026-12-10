"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { Mark } from "@/components/Mark";
import { amount, date, short } from "@/lib/format";
import type { LockRow } from "@/lib/types";
import { useWallet } from "@/lib/wallet";

type Data = { incoming: LockRow[]; created: LockRow[]; now: number };

const ACTIONS = [
  { href: "/lock", tag: "LOCK", title: "Lock tokens", body: "Hold a dev wallet, treasury or LP tokens until a date." },
  { href: "/vesting", tag: "VEST", title: "Create vesting", body: "Cliff then linear release for a team or investors." },
  { href: "/airdrop", tag: "DROP", title: "Send an airdrop", body: "Paste wallets and amounts; each one claims." },
  { href: "/launch", tag: "MINT", title: "Mint a token", body: "New token with its team allocation locked at mint." },
];

const KIND: Record<LockRow["kind"], string> = {
  launch: "Launch allocation",
  lock: "Token lock",
  vesting: "Vesting",
  airdrop: "Airdrop",
  payment: "Payment",
};

const fraction = (l: LockRow) => (BigInt(l.total) === 0n ? 0 : Number((BigInt(l.vested) * 10000n) / BigInt(l.total)) / 10000);

function Ring({ value, label }: { value: number; label: string }) {
  const r = 58;
  const c = 2 * Math.PI * r;
  return (
    <div className="ring">
      <svg width="140" height="140" viewBox="0 0 140 140" aria-hidden>
        <circle cx="70" cy="70" r={r} stroke="var(--unlocked)" strokeWidth="10" fill="none" />
        <circle
          cx="70"
          cy="70"
          r={r}
          stroke="var(--green)"
          strokeWidth="10"
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${c * value} ${c}`}
          transform="rotate(-90 70 70)"
        />
      </svg>
      <div className="ring-value mono">{Math.round(value * 100)}%</div>
      <span className="pill good">{label}</span>
    </div>
  );
}

function Status({ l, now }: { l: LockRow; now: number }) {
  const isDate = l.endTime - l.startTime <= 1000;
  if (now >= l.endTime) return <span className="pill good">Unlocked</span>;
  if (now < l.startTime || isDate) return <span className="pill">Locked until {date(isDate ? l.endTime : l.startTime).split(",")[0]}</span>;
  return <span className="pill good">Vesting</span>;
}

function LockList({ rows, now, mode }: { rows: LockRow[]; now: number; mode: "incoming" | "created" }) {
  if (rows.length === 0) {
    return (
      <p className="muted small" style={{ margin: "6px 4px" }}>
        {mode === "incoming" ? "Nothing is locked for this wallet yet." : "You have not locked anything yet."}
      </p>
    );
  }
  return (
    <div>
      {rows.slice(0, 8).map((l) => (
        <Link
          key={`${l.txHash}-${l.outputIndex}`}
          href={`/token/${l.unit.slice(0, 56)}#lock-${l.txHash.slice(0, 16)}-${l.outputIndex}`}
          className="dash-row"
        >
          <span className="avatar">{l.ticker.slice(0, 2)}</span>
          <span className="dash-main">
            <b>${l.ticker}</b> <span className="muted small">{l.name || KIND[l.kind]}</span>
            <span className="dash-sub">
              <Status l={l} now={now} />
              <span className="mono small muted">
                {mode === "incoming" ? `from ${short(l.locker, 5)}` : `to ${short(l.beneficiary, 5)}`}
              </span>
            </span>
          </span>
          <span className="dash-fig mono">
            {amount(l.remaining)}
            <small>{BigInt(l.claimable) > 0n ? `${amount(l.claimable)} claimable` : "locked"}</small>
          </span>
        </Link>
      ))}
      {rows.length > 8 && <p className="muted small" style={{ margin: "8px 4px 0" }}>And {rows.length - 8} more.</p>}
    </div>
  );
}

export function Dashboard() {
  const { connected, wallets, connect } = useWallet();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!connected?.keyHash) return;
    try {
      const res = await fetch(`/api/dashboard?key=${connected.keyHash}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      setData(body);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [connected?.keyHash]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!connected) {
    return (
      <div style={{ paddingTop: 36 }}>
        <div className="card dash-hero rise">
          <div>
            <p className="eyebrow">Dashboard</p>
            <h1 className="dash-title">
              Your tokens, <span className="fade">released on schedule.</span>
            </h1>
            <p className="muted" style={{ maxWidth: 460, margin: "12px 0 24px" }}>
              Connect a Cardano wallet set to preprod to see what is locked for you, what you have locked for others,
              and what you can claim now.
            </p>
            {wallets.length === 0 ? (
              <p className="note" style={{ maxWidth: 460 }}>
                No Cardano wallet found in this browser. Install Lace or Eternl and switch it to preprod.
              </p>
            ) : (
              <div className="actions">
                {wallets.map((w) => (
                  <button key={w.key} className="btn" onClick={() => void connect(w.key)}>
                    Connect {w.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="dash-mark" aria-hidden>
            <Mark size={120} />
          </div>
        </div>
        <ActionGrid />
      </div>
    );
  }

  const now = data?.now ?? Date.now();
  const incoming = data?.incoming ?? [];
  const created = data?.created ?? [];
  const claimable = incoming.filter((l) => BigInt(l.claimable) > 0n);
  const upcoming = [...incoming, ...created]
    .filter((l) => l.endTime > now)
    .map((l) => (l.startTime > now ? l.startTime : l.endTime));
  const avgVested = incoming.length ? incoming.reduce((s, l) => s + fraction(l), 0) / incoming.length : 0;

  return (
    <div style={{ paddingTop: 36 }}>
      <div className="card dash-hero rise">
        <div style={{ minWidth: 0 }}>
          <p className="eyebrow">Claimable now</p>
          <div className="dash-big">
            {claimable.length === 0 ? (
              <>
                Nothing <span className="fade">yet</span>
              </>
            ) : (
              <>
                {claimable.length} <span className="fade">lock{claimable.length === 1 ? "" : "s"} ready</span>
              </>
            )}
          </div>
          <p className="mono small muted" style={{ margin: "6px 0 22px", overflowWrap: "anywhere" }}>
            {connected.name} · {short(connected.keyHash ?? connected.changeAddress, 8)}
          </p>
          <div className="dash-metrics">
            <div>
              <span>Locked for you</span>
              <b className="mono">{incoming.length}</b>
            </div>
            <div>
              <span>Locked by you</span>
              <b className="mono">{created.length}</b>
            </div>
            <div>
              <span>Tokens involved</span>
              <b className="mono">{new Set([...incoming, ...created].map((l) => l.unit)).size}</b>
            </div>
            <div>
              <span>Next unlock</span>
              <b className="mono">{upcoming.length ? date(Math.min(...upcoming)).split(",")[0] : "–"}</b>
            </div>
          </div>
          {claimable.length > 0 && (
            <Link href="/claim" className="btn" style={{ marginTop: 22 }}>
              Claim now
            </Link>
          )}
        </div>
        <div className="dash-side">
          <Ring value={avgVested} label="Average vested" />
        </div>
      </div>

      <ActionGrid />

      {error && <p className="error">{error}</p>}
      <div className="dash-cols">
        <section className="card">
          <div className="dash-head">
            <h2>Locked for you</h2>
            <Link href="/claim" className="small muted">
              Claim →
            </Link>
          </div>
          {data ? <LockList rows={incoming} now={now} mode="incoming" /> : <p className="muted small">Reading the chain…</p>}
        </section>
        <section className="card">
          <div className="dash-head">
            <h2>Locked by you</h2>
            <Link href="/launches" className="small muted">
              All tokens →
            </Link>
          </div>
          {data ? <LockList rows={created} now={now} mode="created" /> : <p className="muted small">Reading the chain…</p>}
        </section>
      </div>
    </div>
  );
}

function ActionGrid() {
  return (
    <div className="dash-actions">
      {ACTIONS.map((a, i) => (
        <Link key={a.href} href={a.href} className="dash-action rise" style={{ animationDelay: `${80 + i * 60}ms` }}>
          <span className="dash-tag">{a.tag}</span>
          <b>{a.title}</b>
          <span className="muted small">{a.body}</span>
          <span className="dash-arrow" aria-hidden>
            →
          </span>
        </Link>
      ))}
    </div>
  );
}
