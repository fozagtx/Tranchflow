"use client";

import Link from "next/link";
import { type ReactNode, useCallback, useEffect, useState } from "react";

import { Icon, type IconName } from "@/components/Icon";
import { amount, date, short } from "@/lib/format";
import type { LockRow } from "@/lib/types";
import { useWallet } from "@/lib/wallet";

type Data = { incoming: LockRow[]; created: LockRow[]; now: number };

const ACTIONS: { href: string; icon: IconName; title: string; body: string }[] = [
  { href: "/lock", icon: "lock", title: "Lock tokens", body: "Hold them until a date" },
  { href: "/vesting", icon: "vest", title: "Create vesting", body: "Pay a team bit by bit" },
  { href: "/airdrop", icon: "drop", title: "Send an airdrop", body: "Paste wallets and amounts" },
  { href: "/launch", icon: "mint", title: "Mint a token", body: "Locked shares backers can sell" },
];

const KIND: Record<LockRow["kind"], string> = {
  launch: "Launch allocation",
  lock: "Token lock",
  vesting: "Vesting",
  airdrop: "Airdrop",
  payment: "Payment",
};

function Status({ l, now }: { l: LockRow; now: number }) {
  const isDate = l.endTime - l.startTime <= 1000;
  if (now >= l.endTime) return <span className="pill good">Unlocked</span>;
  if (now < l.startTime || isDate) return <span className="pill">Locked until {date(isDate ? l.endTime : l.startTime).split(",")[0]}</span>;
  return <span className="pill good">Vesting</span>;
}

function LockList({ rows, now, mode }: { rows: LockRow[]; now: number; mode: "incoming" | "created" }) {
  if (rows.length === 0) {
    return (
      <p className="card dash-empty">
        {mode === "incoming" ? "Nothing is locked for this wallet yet." : "You have not locked anything yet."}
      </p>
    );
  }
  return (
    <div className="card table-card">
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
      {rows.length > 8 && <p className="dash-empty">And {rows.length - 8} more.</p>}
    </div>
  );
}

/** `children` is the public table of locked tokens, shown with or without a wallet. */
export function Dashboard({ children }: { children: ReactNode }) {
  const { connected, openPicker } = useWallet();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setData(null);
    setError(null);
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

  const now = data?.now ?? 0;
  const incoming = data?.incoming ?? [];
  const created = data?.created ?? [];
  const claimable = incoming.filter((l) => BigInt(l.claimable) > 0n);
  const upcoming = [...incoming, ...created]
    .filter((l) => l.endTime > now)
    .map((l) => (l.startTime > now ? l.startTime : l.endTime));
  const figure = (value: number | string) => (data ? value : "–");
  const noKey = connected && !connected.keyHash;
  const waiting = noKey ? "This wallet can't hold locks." : error ? "Your locks can't be read right now." : "Reading the chain…";

  return (
    <>
      <header className="page-head">
        <h1>Your tokens</h1>
      </header>

      <section aria-label="Your locks at a glance" className="stats" style={{ marginTop: 0 }}>
        <Figure label="Ready to claim" value={figure(claimable.length)} note={claimable.length === 1 ? "lock" : "locks"} />
        <Figure label="Locked for you" value={figure(incoming.length)} note="you can claim these on schedule" />
        <Figure label="Locked by you" value={figure(created.length)} note="for other people, or your later self" />
        <Figure
          label="Next unlock"
          value={figure(upcoming.length ? date(Math.min(...upcoming)).split(",")[0]! : "None")}
          note={connected ? "across all your locks" : "connect a wallet to see yours"}
        />
      </section>

      <div className="dash-cols">
        <section>
          <div className="dash-head">
            <h2>Your wallet</h2>
          </div>
          <div className="card dash-wallet">
            {!connected ? (
              <>
                <p className="muted" style={{ margin: "0 0 20px", fontSize: 17 }}>
                  Connect a Cardano wallet set to preprod to see what is locked for you and what you can claim.
                </p>
                <button className="btn" onClick={() => openPicker()}>
                  <Icon name="wallet" size={18} /> Connect wallet
                </button>
              </>
            ) : noKey ? (
              <p className="muted" style={{ margin: 0 }}>
                This wallet&apos;s address has no payment key, so nothing can be locked for it. Try another wallet.
              </p>
            ) : (
              <>
                <span className="muted small">Ready to claim</span>
                <p className="dash-big">
                  {data ? (claimable.length ? `${claimable.length} lock${claimable.length === 1 ? "" : "s"}` : "Nothing yet") : "–"}
                </p>
                <dl className="kv">
                  <dt>Wallet</dt>
                  <dd>{connected.name}</dd>
                  <dt>Key</dt>
                  <dd>{short(connected.keyHash!, 6)}</dd>
                  <dt>Tokens involved</dt>
                  <dd>{figure(new Set([...incoming, ...created].map((l) => l.unit)).size)}</dd>
                </dl>
                <Link href="/claim" className={claimable.length ? "btn" : "btn ghost"}>
                  {claimable.length ? "Claim now" : "Open claims"}
                </Link>
              </>
            )}
          </div>
          <div className="dash-head">
            <h2>Start something</h2>
          </div>
          <ul className="dash-actions">
            {ACTIONS.map((a) => (
              <li key={a.href}>
                <Link href={a.href} className="dash-action">
                  <span className="dash-icon">
                    <Icon name={a.icon} />
                  </span>
                  <span>
                    <b>{a.title}</b>
                    <span className="muted small">{a.body}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section>
          {error && (
            <p className="error" role="alert" style={{ marginTop: 0 }}>
              {error}
            </p>
          )}
          {connected && (
            <>
              <div className="dash-head">
                <h2>Locked for you</h2>
                <Link href="/claim">Claim</Link>
              </div>
              {data ? <LockList rows={incoming} now={now} mode="incoming" /> : <p className="card dash-empty">{waiting}</p>}
              <div className="dash-head">
                <h2>Locked by you</h2>
              </div>
              {data ? <LockList rows={created} now={now} mode="created" /> : <p className="card dash-empty">{waiting}</p>}
            </>
          )}
          <div className="dash-head">
            <h2>Everything locked on Tranchflow</h2>
            <Link href="/launches">See all</Link>
          </div>
          {children}
        </section>
      </div>
    </>
  );
}

function Figure({ label, value, note }: { label: string; value: number | string; note: string }) {
  return (
    <div className="stat">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      <div className="sub">{note}</div>
    </div>
  );
}
