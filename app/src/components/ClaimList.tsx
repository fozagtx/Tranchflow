"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { amount, date, explorer, percent, short } from "@/lib/format";
import type { Position } from "@/lib/types";
import { api, useWallet } from "@/lib/wallet";

type Outcome =
  | { kind: "ok"; text: string; txHash?: string }
  | { kind: "rejected"; text: string }
  | { kind: "error"; text: string };

export function ClaimList() {
  const { connected, payer, signAndSubmit } = useWallet();
  const [positions, setPositions] = useState<Position[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});

  const load = useCallback(async () => {
    if (!connected?.keyHash) return;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/positions?key=${connected.keyHash}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      setPositions(body);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [connected?.keyHash]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!connected) return <div className="note">Connect the beneficiary wallet to see its locked allocations.</div>;
  if (!connected.keyHash) {
    return <div className="note">This wallet&apos;s address has no payment key, so it cannot be a beneficiary.</div>;
  }

  const id = (p: Position) => `${p.txHash}#${p.outputIndex}`;
  const record = (p: Position, o: Outcome) => setOutcomes((all) => ({ ...all, [id(p)]: o }));
  const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

  async function claim(p: Position) {
    setBusy(id(p));
    try {
      const built = await api<{ tx: string }>("/api/claim", {
        ...(await payer()),
        mode: "claim",
        lock: { txHash: p.txHash, outputIndex: p.outputIndex },
      });
      const txHash = await signAndSubmit(built.tx);
      record(p, { kind: "ok", text: `Claimed the vested $${p.ticker}. The rest stays locked.`, txHash });
      setTimeout(() => void load(), 25_000);
    } catch (e) {
      record(p, { kind: "error", text: message(e) });
    } finally {
      setBusy(null);
    }
  }

  async function early(p: Position) {
    setBusy(id(p));
    try {
      const result = await api<{ rejected: boolean; reason?: string }>("/api/claim", {
        ...(await payer()),
        mode: "early",
        lock: { txHash: p.txHash, outputIndex: p.outputIndex },
      });
      record(
        p,
        result.rejected
          ? {
              kind: "rejected",
              text: `Rejected by the vesting contract. The transaction tried to take all ${amount(p.remaining)} still locked and leave nothing behind. ${result.reason ?? ""}`,
            }
          : { kind: "error", text: "Unexpected: the early withdrawal built. Please report this." },
      );
    } catch (e) {
      record(p, { kind: "error", text: message(e) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      {loadError && <p className="error">{loadError}</p>}
      {loading && positions === null && <p className="muted">Reading the vesting contract…</p>}
      {positions?.length === 0 && (
        <div className="note">No locked allocations name this wallet ({short(connected.keyHash)}) as beneficiary.</div>
      )}
      {positions?.map((p) => {
        const o = outcomes[id(p)];
        const now = Date.now();
        const beforeCliff = now < p.startTime;
        const fully = now >= p.endTime;
        return (
          <div className="card" key={id(p)}>
            <div className="alloc-head">
              <h3 style={{ margin: 0 }}>
                <Link href={`/token/${p.policyId}`}>${p.ticker}</Link>{" "}
                {p.verified ? (
                  <span className="badge" style={{ marginLeft: 8 }}>
                    Minted with Tranchflow
                  </span>
                ) : (
                  <span className="pill" style={{ marginLeft: 8 }}>
                    Lock
                  </span>
                )}
              </h3>
              <span className="mono">{amount(p.remaining)} still locked</span>
            </div>
            <dl className="kv">
              <dt>Total in this lock</dt>
              <dd>{amount(p.total)}</dd>
              <dt>Vested so far</dt>
              <dd>
                {amount(p.vested)} ({percent(p.vested, p.total)})
              </dd>
              <dt>Claimable now</dt>
              <dd>
                <b>{amount(p.claimable)}</b>
              </dd>
              <dt>Cliff ends</dt>
              <dd>{date(p.startTime)}</dd>
              <dt>Fully vested</dt>
              <dd>{date(p.endTime)}</dd>
            </dl>
            <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
              <button
                className="btn"
                disabled={busy !== null || beforeCliff || p.claimable === "0"}
                onClick={() => claim(p)}
              >
                {busy === id(p) ? "Working…" : beforeCliff ? "Cliff not reached" : `Claim ${amount(p.claimable)}`}
              </button>
              {!fully && (
                <button className="btn danger" disabled={busy !== null} onClick={() => early(p)}>
                  Try to withdraw everything now
                </button>
              )}
            </div>
            {o && (
              <div
                className={`verdict ${o.kind === "ok" ? "ok" : o.kind === "rejected" ? "bad" : "wait"}`}
                style={{ marginTop: 14, padding: 14 }}
              >
                <span className="verdict-icon">{o.kind === "ok" ? "✓" : "✗"}</span>
                <div className="small" style={{ overflowWrap: "anywhere" }}>
                  {o.text}
                  {o.kind === "ok" && o.txHash && (
                    <>
                      {" "}
                      <a href={`${explorer}/tx/${o.txHash}`} target="_blank" rel="noreferrer" className="mono">
                        {short(o.txHash)}
                      </a>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
