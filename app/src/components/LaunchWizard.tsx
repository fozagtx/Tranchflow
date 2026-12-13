"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { ada, amount, duration } from "@/lib/format";
import { api, useWallet } from "@/lib/wallet";

const UNITS = { minutes: 60_000, days: 86_400_000, months: 30 * 86_400_000 } as const;
type Unit = keyof typeof UNITS;

type Row = {
  label: string;
  beneficiary: string;
  percent: string;
  cliff: string;
  cliffUnit: Unit;
  vest: string;
  vestUnit: Unit;
  /** Team allocation: locked to its key, never tradable. */
  team: boolean;
  /** Split into monthly tranche tokens the beneficiary can trade. */
  tradable: boolean;
};

/** Monthly tranches a vesting length makes (mirrors trancheCount off-chain). */
const trancheCount = (ms: number) => (ms > 0 ? Math.max(1, Math.round(ms / UNITS.months)) : 1);

const COLORS = ["#15171c", "#4a5160", "#7d8494", "#a9aebb"];

const blank = (label: string, percent: string, cliff: string, vest: string): Row => ({
  label,
  beneficiary: "",
  percent,
  cliff,
  cliffUnit: "months",
  vest,
  vestUnit: "months",
  team: label === "Team",
  tradable: false,
});

type BuildResult = { tx: string; policyId: string; launchFee: string; fee: string };

export function LaunchWizard() {
  const { connected, payer, signAndSubmit } = useWallet();
  const [ticker, setTicker] = useState("UNRUG");
  const [supply, setSupply] = useState("1000000000");
  const [rows, setRows] = useState<Row[]>([blank("Team", "20", "3", "12"), blank("Advisors", "5", "1", "6")]);
  const [settings, setSettings] = useState<{ launchFee: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ policyId: string; txHash: string } | null>(null);

  useEffect(() => {
    fetch("/api/settings")
      .then((r) => r.json())
      .then((s) => (s.error ? setError(s.error) : setSettings(s)))
      .catch(() => setError("Could not read the launch fee"));
  }, []);

  // Default every empty beneficiary to the connected wallet's key.
  useEffect(() => {
    if (connected?.keyHash) {
      setRows((rs) => rs.map((r) => (r.beneficiary ? r : { ...r, beneficiary: connected.keyHash! })));
    }
  }, [connected?.keyHash]);

  const supplyBig = /^[1-9][0-9]{0,18}$/.test(supply) ? BigInt(supply) : 0n;
  const bpsOf = (r: Row) => Math.round(Number(r.percent) * 100);
  const totalBps = rows.reduce((s, r) => s + (Number.isFinite(bpsOf(r)) ? bpsOf(r) : 0), 0);

  const problems = useMemo(() => {
    const p: string[] = [];
    if (!/^[A-Za-z0-9]{1,32}$/.test(ticker)) p.push("Ticker: 1 to 32 letters or digits.");
    if (rows.some((r) => r.tradable) && ticker.length > 23) {
      p.push("Ticker: at most 23 characters with tradable allocations (tranche tokens add a date).");
    }
    const tranches = rows.reduce(
      (n, r) => n + (r.tradable ? trancheCount(Number(r.vest) * UNITS[r.vestUnit]) : 0),
      0,
    );
    if (tranches > 12) p.push(`At most 12 monthly tranches per launch (these make ${tranches}).`);
    if (supplyBig <= 0n) p.push("Supply must be a positive whole number.");
    if (totalBps > 10000) p.push("Locked shares add up to more than 100%.");
    rows.forEach((r, i) => {
      const name = r.label || `Allocation ${i + 1}`;
      if (!(bpsOf(r) > 0)) p.push(`${name}: share must be above 0%.`);
      if (!r.beneficiary.trim()) p.push(`${name}: add a beneficiary.`);
      if (!(Number(r.vest) > 0)) p.push(`${name}: vesting must be longer than 0.`);
      if (!(Number(r.cliff) >= 0)) p.push(`${name}: cliff cannot be negative.`);
      if (r.team && r.tradable) p.push(`${name}: a team allocation cannot be tradable.`);
    });
    return p;
  }, [ticker, supplyBig, totalBps, rows]);

  const update = (i: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function launch() {
    setError(null);
    try {
      setBusy("Building the transaction…");
      const built = await api<BuildResult>("/api/launch", {
        ...(await payer()),
        ticker,
        supply,
        allocations: rows.map((r) => ({
          label: r.label,
          beneficiary: r.beneficiary.trim(),
          bps: bpsOf(r),
          cliffMs: Math.round(Number(r.cliff) * UNITS[r.cliffUnit]),
          durationMs: Math.round(Number(r.vest) * UNITS[r.vestUnit]),
          team: r.team,
          tradable: r.tradable,
        })),
      });
      setBusy("Sign in your wallet…");
      const txHash = await signAndSubmit(built.tx);
      setDone({ policyId: built.policyId, txHash });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  if (done) {
    return (
      <div className="verdict ok" style={{ marginTop: 24 }}>
        <span className="verdict-icon">✓</span>
        <div>
          <h1>${ticker} is launched and its allocations are locked</h1>
          <p>
            Transaction <span className="mono">{done.txHash}</span> is submitted. Give the indexer a minute, then share
            your trust page:
          </p>
          <p style={{ marginTop: 12 }}>
            <Link className="btn" href={`/token/${done.policyId}`}>
              Open the trust page
            </Link>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="layout-wizard" style={{ marginTop: 24 }}>
      <div>
        <div className="card">
          <div className="row two">
            <div className="field">
              <label htmlFor="ticker">Ticker</label>
              <input id="ticker" className="input" value={ticker} onChange={(e) => setTicker(e.target.value.trim())} />
              <span className="hint">Also the on-chain asset name.</span>
            </div>
            <div className="field">
              <label htmlFor="supply">Total supply</label>
              <input
                id="supply"
                className="input mono"
                inputMode="numeric"
                value={supply}
                onChange={(e) => setSupply(e.target.value.replace(/[^0-9]/g, ""))}
              />
              <span className="hint">Minted once. No one can mint more, ever.</span>
            </div>
          </div>
        </div>

        {rows.map((r, i) => (
          <div className="card" key={i}>
            <div className="alloc-head" style={{ marginBottom: 14 }}>
              <input
                className="input"
                style={{ maxWidth: 220, fontWeight: 600 }}
                value={r.label}
                onChange={(e) => update(i, { label: e.target.value })}
                aria-label="Allocation name"
              />
              {rows.length > 1 && (
                <button className="btn ghost sm" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                  Remove
                </button>
              )}
            </div>
            <div className="field" style={{ marginBottom: 14 }}>
              <label>Beneficiary</label>
              <input
                className="input mono"
                placeholder="addr_test1… or a payment key hash"
                value={r.beneficiary}
                onChange={(e) => update(i, { beneficiary: e.target.value })}
              />
              <span className="hint">Only this key can claim. Defaults to your connected wallet.</span>
            </div>
            <div className="row three">
              <div className="field">
                <label>Share of supply</label>
                <input
                  className="input mono"
                  value={r.percent}
                  onChange={(e) => update(i, { percent: e.target.value.replace(/[^0-9.]/g, "") })}
                />
                <span className="hint">%</span>
              </div>
              <div className="field">
                <label>Cliff</label>
                <input className="input mono" value={r.cliff} onChange={(e) => update(i, { cliff: e.target.value })} />
                <UnitSelect value={r.cliffUnit} onChange={(u) => update(i, { cliffUnit: u })} />
              </div>
              <div className="field">
                <label>Then vests over</label>
                <input className="input mono" value={r.vest} onChange={(e) => update(i, { vest: e.target.value })} />
                <UnitSelect value={r.vestUnit} onChange={(u) => update(i, { vestUnit: u })} />
              </div>
            </div>
            <div className="row two" style={{ marginTop: 14 }}>
              <label className="small">
                <input
                  type="checkbox"
                  checked={r.team}
                  onChange={(e) => update(i, { team: e.target.checked, tradable: e.target.checked ? false : r.tradable })}
                />{" "}
                Team allocation
                <span className="hint" style={{ display: "block" }}>
                  Locked to its key. The contract refuses to make it tradable.
                </span>
              </label>
              <label className="small">
                <input
                  type="checkbox"
                  checked={r.tradable}
                  disabled={r.team}
                  onChange={(e) => update(i, { tradable: e.target.checked })}
                />{" "}
                Tradable tranche tokens
                <span className="hint" style={{ display: "block" }}>
                  {r.tradable
                    ? `${trancheCount(Number(r.vest) * UNITS[r.vestUnit])} monthly unlocks at 00:00 UTC. Each gets a token like ${ticker || "TICKER"}.20270601, burned 1:1 for real tokens after its date.`
                    : "Split into monthly tokens the holder can sell before they unlock."}
                </span>
              </label>
            </div>
          </div>
        ))}
        {rows.length < 4 && (
          <button
            className="btn ghost"
            style={{ marginTop: 16 }}
            onClick={() => setRows([...rows, { ...blank(`Allocation ${rows.length + 1}`, "5", "6", "12"), beneficiary: connected?.keyHash ?? "" }])}
          >
            Add an allocation
          </button>
        )}
      </div>

      <div className="sticky">
        <div className="card">
          <h3 style={{ margin: 0 }}>Preview</h3>
          <div className="bar" style={{ height: 18 }}>
            {rows.map((r, i) => (
              <span key={i} style={{ width: `${Math.max(0, bpsOf(r)) / 100}%`, background: COLORS[i] }} />
            ))}
          </div>
          <table className="table" style={{ fontSize: 13 }}>
            <tbody>
              {rows.map((r, i) => {
                const bps = bpsOf(r);
                const cliffMs = Number(r.cliff) * UNITS[r.cliffUnit];
                const vestMs = Number(r.vest) * UNITS[r.vestUnit];
                return (
                  <tr key={i}>
                    <td>
                      <i style={{ display: "inline-block", width: 10, height: 10, background: COLORS[i], borderRadius: 2, marginRight: 8 }} />
                      {r.label || `Allocation ${i + 1}`}
                    </td>
                    <td className="mono">{bps > 0 ? amount((supplyBig * BigInt(bps)) / 10000n) : "-"}</td>
                    <td className="small muted">
                      {cliffMs > 0 ? `${duration(cliffMs)} cliff, ` : "no cliff, "}
                      {r.tradable
                        ? `${trancheCount(vestMs)} tradable monthly tranches`
                        : vestMs > 0
                          ? duration(vestMs)
                          : "-"}
                    </td>
                  </tr>
                );
              })}
              <tr>
                <td>Unlocked, to you</td>
                <td className="mono">
                  {amount(supplyBig - rows.reduce((s, r) => s + (bpsOf(r) > 0 ? (supplyBig * BigInt(bpsOf(r))) / 10000n : 0n), 0n))}
                </td>
                <td className="small muted">{Math.max(0, 100 - totalBps / 100)}%</td>
              </tr>
            </tbody>
          </table>
          <dl className="kv">
            <dt>Locked at mint</dt>
            <dd>{(totalBps / 100).toFixed(2)}%</dd>
            <dt>Launch fee</dt>
            <dd>{settings ? ada(settings.launchFee) : "…"}</dd>
            <dt>Each lock holds</dt>
            <dd>2 ADA min, returned when the lock empties</dd>
          </dl>
          <div className="note" style={{ marginTop: 16 }}>
            The creator can recover a lock&apos;s leftover only one year after it fully vests. Your trust page will say so.
          </div>
          {problems.length > 0 && (
            <ul className="error" style={{ paddingLeft: 18 }}>
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {error && <p className="error">{error}</p>}
          <button
            className="btn"
            style={{ width: "100%", marginTop: 16 }}
            disabled={!connected || problems.length > 0 || busy !== null}
            onClick={launch}
          >
            {busy ?? (connected ? `Launch $${ticker || "…"} and lock` : "Connect a wallet to launch")}
          </button>
        </div>
      </div>
    </div>
  );
}

function UnitSelect({ value, onChange }: { value: Unit; onChange: (u: Unit) => void }) {
  return (
    <select className="input" style={{ height: 32 }} value={value} onChange={(e) => onChange(e.target.value as Unit)}>
      <option value="minutes">minutes</option>
      <option value="days">days</option>
      <option value="months">months</option>
    </select>
  );
}
