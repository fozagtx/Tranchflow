"use client";

import { useState } from "react";

import { amount, date, explorer } from "@/lib/format";
import type { TrancheView } from "@/lib/types";
import { api, useWallet } from "@/lib/wallet";

/**
 * The launch's tranche tokens. Each is a claim on real tokens that unlock on
 * one day; whoever holds it can burn it for them from that day on.
 */
export function TrancheList({ tranches, now }: { tranches: TrancheView[]; now: number }) {
  const { connected, payer, signAndSubmit, openPicker } = useWallet();
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Record<string, { ok: boolean; text: string; txHash?: string }>>({});

  async function redeem(t: TrancheView) {
    if (!connected) return openPicker();
    setBusy(t.unit);
    try {
      const built = await api<{ tx: string }>("/api/redeem", {
        ...(await payer()),
        unit: t.unit,
        amount: (amounts[t.unit] ?? "").trim(),
      });
      const txHash = await signAndSubmit(built.tx);
      setOutcome((o) => ({ ...o, [t.unit]: { ok: true, text: `Burned ${t.name} for the real tokens.`, txHash } }));
    } catch (e) {
      setOutcome((o) => ({ ...o, [t.unit]: { ok: false, text: e instanceof Error ? e.message : String(e) } }));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="card table-card">
      <p className="muted" style={{ margin: 0, padding: 24 }}>
        Each tranche token is an ordinary native token you can hold, send or trade. From its unlock day, anyone holding it
        can burn it 1:1 for the real tokens locked behind it. Before that day the locks release nothing.
      </p>
      <table className="table">
        <thead>
          <tr>
            <th>Tranche token</th>
            <th>Unlocks</th>
            <th>Locked behind it</th>
            <th>Redeem</th>
          </tr>
        </thead>
        <tbody>
          {tranches.map((t) => {
            const open = now >= t.unlocksAt;
            const o = outcome[t.unit];
            return (
              <tr key={t.unit}>
                <td className="mono small">{t.name}</td>
                <td className="small">{date(t.unlocksAt)}</td>
                <td className="mono small">{amount(t.locked)}</td>
                <td>
                  {open ? (
                    <div style={{ display: "flex", gap: 8 }}>
                      <input
                        className="input"
                        aria-label={`Amount of ${t.name}`}
                        inputMode="numeric"
                        placeholder="Amount"
                        value={amounts[t.unit] ?? ""}
                        onChange={(e) => setAmounts((a) => ({ ...a, [t.unit]: e.target.value }))}
                        style={{ width: 120 }}
                      />
                      <button className="btn" disabled={busy !== null} onClick={() => void redeem(t)}>
                        {busy === t.unit ? "Building…" : "Redeem"}
                      </button>
                    </div>
                  ) : (
                    <span className="small muted">Opens {date(t.unlocksAt)}</span>
                  )}
                  {o && (
                    <p className={o.ok ? "small" : "error small"}>
                      {o.text}{" "}
                      {o.txHash && (
                        <a href={`${explorer}/tx/${o.txHash}`} target="_blank" rel="noreferrer">
                          View transaction
                        </a>
                      )}
                    </p>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
