"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { amount, date, duration, explorer, short } from "@/lib/format";
import type { Holding } from "@/lib/types";
import { api, useWallet } from "@/lib/wallet";

export type FormKind = "lock" | "vesting" | "airdrop";

const PER_TX = 30;
const MIN = 60_000;
const DAY = 86_400_000;
const UNITS = { minutes: MIN, days: DAY, months: 30 * DAY } as const;
type Unit = keyof typeof UNITS;

type Row = { recipient: string; amount: string; label: string };
type Step = { txHash?: string; state: "waiting" | "signing" | "confirming" | "done" | "failed"; error?: string };

const COPY: Record<FormKind, { button: string; namePh: string; done: string }> = {
  lock: { button: "Lock tokens", namePh: "Dev wallet, LP tokens, Treasury", done: "Locked" },
  vesting: { button: "Create vesting", namePh: "Seed round, Team, Advisors", done: "Vesting created" },
  airdrop: { button: "Send airdrop", namePh: "Season 1 airdrop", done: "Airdrop sent" },
};

/** Parse "address, amount[, label]" lines. The server re-checks every row. */
function parseCsv(text: string): { rows: Row[]; errors: string[] } {
  const rows: Row[] = [];
  const errors: string[] = [];
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .forEach((line, i) => {
      const [who = "", amt = "", ...rest] = line.split(/[,;\t]/).map((c) => c.trim());
      if (i === 0 && !/^\d+$/.test(amt)) return;
      if (!/^(addr(_test)?1[0-9a-z]+|[0-9a-fA-F]{56})$/.test(who)) errors.push(`Line ${i + 1}: not an address`);
      else if (!/^[1-9]\d*$/.test(amt)) errors.push(`Line ${i + 1}: amount must be a whole number`);
      else rows.push({ recipient: who, amount: amt, label: rest.join(" ") });
    });
  return { rows, errors };
}

const toLocalInput = (ms: number) => {
  const d = new Date(ms - new Date().getTimezoneOffset() * MIN);
  return d.toISOString().slice(0, 16);
};

export function LockForm({ kind }: { kind: FormKind }) {
  const { connected, payer, signAndSubmit } = useWallet();
  const [holdings, setHoldings] = useState<Holding[] | null>(null);
  const [unit, setUnit] = useState("");
  const [name, setName] = useState("");
  const [rows, setRows] = useState<Row[]>([{ recipient: "", amount: "", label: "" }]);
  const [csv, setCsv] = useState("");
  const [unlockAt, setUnlockAt] = useState(() => toLocalInput(Date.now() + 90 * DAY));
  const [cliff, setCliff] = useState({ n: "3", unit: "months" as Unit });
  const [vest, setVest] = useState({ n: "12", unit: "months" as Unit });
  const [instant, setInstant] = useState(true);
  const [steps, setSteps] = useState<Step[]>([]);
  const [error, setError] = useState<string | null>(null);
  const busy = steps.some((s) => s.state === "signing" || s.state === "confirming");

  useEffect(() => {
    if (!connected) return;
    payer()
      .then((p) => api<Holding[]>("/api/holdings", p))
      .then((h) => {
        setHoldings(h);
        if (h[0]) setUnit((u) => u || h[0]!.unit);
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected?.changeAddress]);

  const token = holdings?.find((h) => h.unit === unit);
  const parsed = useMemo(() => (kind === "airdrop" ? parseCsv(csv) : null), [kind, csv]);
  const effectiveRows: Row[] =
    kind === "airdrop"
      ? (parsed?.rows ?? [])
      : rows
          .filter((r) => r.amount)
          .map((r) => ({ ...r, recipient: r.recipient.trim() || connected?.keyHash || "" }));
  const total = effectiveRows.reduce((s, r) => s + (/^\d+$/.test(r.amount) ? BigInt(r.amount) : 0n), 0n);
  const batches = Math.ceil(effectiveRows.length / PER_TX);

  const schedule = (() => {
    if (kind === "lock") return { type: "date", unlockAt: new Date(unlockAt).getTime() };
    if (kind === "airdrop" && instant) return { type: "date", unlockAt: Date.now() + 3 * MIN };
    const cliffMs = Number(cliff.n || 0) * UNITS[cliff.unit];
    const durationMs = Number(vest.n || 0) * UNITS[vest.unit];
    return { type: "linear", startAt: null, cliffMs: kind === "airdrop" ? 0 : cliffMs, durationMs };
  })();

  const summary =
    schedule.type === "date"
      ? kind === "airdrop"
        ? "Claimable by each recipient in about 3 minutes"
        : `Nothing moves until ${date(schedule.unlockAt as number)}`
      : `${schedule.cliffMs ? `${duration(schedule.cliffMs as number)} cliff, then ` : ""}vests linearly over ${duration(schedule.durationMs as number)}`;

  const problems: string[] = [];
  if (!unit) problems.push("Pick a token.");
  if (effectiveRows.length === 0) problems.push(kind === "airdrop" ? "Paste at least one recipient." : "Enter an amount.");
  if (token && total > BigInt(token.quantity)) problems.push(`You hold only ${amount(token.quantity)} ${token.name}.`);
  if (parsed?.errors.length) problems.push(...parsed.errors.slice(0, 3));
  if (kind === "lock" && !(new Date(unlockAt).getTime() > Date.now())) problems.push("The unlock date must be in the future.");

  async function submit() {
    setError(null);
    const chunks: Row[][] = [];
    for (let i = 0; i < effectiveRows.length; i += PER_TX) chunks.push(effectiveRows.slice(i, i + PER_TX));
    const next: Step[] = chunks.map(() => ({ state: "waiting" }));
    setSteps([...next]);
    for (let i = 0; i < chunks.length; i++) {
      try {
        next[i] = { state: "signing" };
        setSteps([...next]);
        const built = await api<{ tx: string; txHash: string }>("/api/locks", {
          ...(await payer()),
          unit,
          kind,
          name,
          rows: chunks[i],
          schedule,
        });
        const txHash = await signAndSubmit(built.tx);
        next[i] = { state: "confirming", txHash };
        setSteps([...next]);
        // The next batch spends this one's change: wait for it to land.
        for (let t = 0; t < 60; t++) {
          await new Promise((r) => setTimeout(r, 4000));
          const res = await fetch(`/api/tx/${txHash}`);
          if (res.ok && (await res.json()).confirmed) break;
        }
        next[i] = { state: "done", txHash };
        setSteps([...next]);
      } catch (e) {
        next[i] = { ...next[i], state: "failed", error: e instanceof Error ? e.message : String(e) };
        setSteps([...next]);
        return;
      }
    }
  }

  const finished = steps.length > 0 && steps.every((s) => s.state === "done");

  return (
    <div className="layout-wizard">
      <div>
        <div className="card">
          <div className="row two">
            <div className="field">
              <label>Token</label>
              {connected ? (
                <select className="input" value={unit} onChange={(e) => setUnit(e.target.value)} disabled={busy}>
                  {holdings === null && <option>Reading your wallet…</option>}
                  {holdings?.length === 0 && <option value="">No native tokens in this wallet</option>}
                  {holdings?.map((h) => (
                    <option key={h.unit} value={h.unit}>
                      {h.name} · {amount(h.quantity)}
                    </option>
                  ))}
                </select>
              ) : (
                <input className="input" disabled placeholder="Connect a wallet first" />
              )}
              <span className="hint">{token ? `Policy ${short(token.policyId, 6)}` : "Any native token you hold."}</span>
            </div>
            <div className="field">
              <label>Name</label>
              <input
                className="input"
                value={name}
                maxLength={60}
                placeholder={COPY[kind].namePh}
                onChange={(e) => setName(e.target.value)}
              />
              <span className="hint">Public: shown on the token&apos;s dashboard.</span>
            </div>
          </div>
        </div>

        <div className="card">
          <h3 style={{ margin: "0 0 14px", fontSize: 16 }}>{kind === "airdrop" ? "Recipients" : kind === "lock" ? "Amount" : "Recipients"}</h3>
          {kind === "airdrop" ? (
            <div className="field">
              <textarea
                className="input mono"
                style={{ height: 180, padding: 14, borderRadius: 13, resize: "vertical" }}
                placeholder={"address, amount\naddr_test1qz…, 5000\naddr_test1qy…, 1200"}
                value={csv}
                onChange={(e) => setCsv(e.target.value)}
              />
              <span className="hint">
                One recipient per line: an address (or payment key hash) and a whole-number amount. Recipients claim on
                the Claim page. {parsed && parsed.rows.length > 0 && `${parsed.rows.length} recipients, ${amount(total)} in total.`}
              </span>
            </div>
          ) : (
            <>
              {rows.map((r, i) => (
                <div className="row three" key={i} style={{ marginBottom: 10, gridTemplateColumns: kind === "lock" ? "1fr 1fr" : "1.6fr 1fr 1fr" }}>
                  <div className="field">
                    {i === 0 && <label>{kind === "lock" ? "Who can claim at unlock" : "Recipient"}</label>}
                    <input
                      className="input mono"
                      placeholder={connected?.keyHash ? "Your wallet (leave empty)" : "addr_test1… or key hash"}
                      value={r.recipient}
                      onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, recipient: e.target.value } : x)))}
                    />
                  </div>
                  <div className="field">
                    {i === 0 && <label>Amount</label>}
                    <div style={{ display: "flex", gap: 6 }}>
                      <input
                        className="input mono"
                        inputMode="numeric"
                        placeholder="0"
                        value={r.amount}
                        onChange={(e) =>
                          setRows(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value.replace(/\D/g, "") } : x)))
                        }
                      />
                      {kind === "lock" && token && (
                        <button
                          className="btn ghost sm"
                          style={{ height: 44 }}
                          onClick={() => setRows([{ ...r, amount: token.quantity }])}
                        >
                          Max
                        </button>
                      )}
                    </div>
                  </div>
                  {kind === "vesting" && (
                    <div className="field">
                      {i === 0 && <label>Label</label>}
                      <input
                        className="input"
                        placeholder="Investor A"
                        value={r.label}
                        onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                      />
                    </div>
                  )}
                </div>
              ))}
              {kind === "vesting" && (
                <button
                  className="btn ghost sm"
                  onClick={() => setRows([...rows, { recipient: "", amount: "", label: "" }])}
                  disabled={rows.length >= 100}
                >
                  Add recipient
                </button>
              )}
            </>
          )}
        </div>

        <div className="card">
          <h3 style={{ margin: "0 0 14px", fontSize: 16 }}>Schedule</h3>
          {kind === "lock" && (
            <div className="field">
              <label>Unlock date</label>
              <input className="input" type="datetime-local" value={unlockAt} onChange={(e) => setUnlockAt(e.target.value)} />
              <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                {[
                  ["1 month", 30],
                  ["3 months", 90],
                  ["6 months", 180],
                  ["1 year", 365],
                  ["2 years", 730],
                ].map(([label, days]) => (
                  <button
                    key={label}
                    className="btn ghost sm"
                    onClick={() => setUnlockAt(toLocalInput(Date.now() + Number(days) * DAY))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {kind === "airdrop" && (
            <div className="tabs" style={{ marginBottom: 14 }}>
              <button className={instant ? "tab on" : "tab"} onClick={() => setInstant(true)}>
                Instant claim
              </button>
              <button className={!instant ? "tab on" : "tab"} onClick={() => setInstant(false)}>
                Vested airdrop
              </button>
            </div>
          )}
          {(kind === "vesting" || (kind === "airdrop" && !instant)) && (
            <div className="row two">
              {kind === "vesting" && (
                <div className="field">
                  <label>Cliff</label>
                  <div style={{ display: "flex", gap: 6 }}>
                    <input className="input mono" value={cliff.n} onChange={(e) => setCliff({ ...cliff, n: e.target.value.replace(/\D/g, "") })} />
                    <select className="input" value={cliff.unit} onChange={(e) => setCliff({ ...cliff, unit: e.target.value as Unit })}>
                      {Object.keys(UNITS).map((u) => (
                        <option key={u}>{u}</option>
                      ))}
                    </select>
                  </div>
                  <span className="hint">Nothing can be claimed before the cliff ends.</span>
                </div>
              )}
              <div className="field">
                <label>Then vests over</label>
                <div style={{ display: "flex", gap: 6 }}>
                  <input className="input mono" value={vest.n} onChange={(e) => setVest({ ...vest, n: e.target.value.replace(/\D/g, "") })} />
                  <select className="input" value={vest.unit} onChange={(e) => setVest({ ...vest, unit: e.target.value as Unit })}>
                    {Object.keys(UNITS).map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                </div>
                <span className="hint">Released linearly, second by second.</span>
              </div>
            </div>
          )}
          {kind === "airdrop" && instant && (
            <p className="muted small" style={{ margin: 0 }}>
              Each recipient gets their own claim at the vesting contract, claimable a few minutes after the airdrop lands.
            </p>
          )}
        </div>
      </div>

      <div className="sticky">
        <div className="card">
          <p className="eyebrow" style={{ marginBottom: 10 }}>
            Summary
          </p>
          <dl className="kv" style={{ borderTop: 0, paddingTop: 0, marginTop: 0 }}>
            <dt>Token</dt>
            <dd>{token?.name ?? "–"}</dd>
            <dt>Total</dt>
            <dd>{amount(total)}</dd>
            <dt>Recipients</dt>
            <dd>{effectiveRows.length}</dd>
            <dt>Schedule</dt>
            <dd style={{ fontFamily: "inherit" }}>{summary}</dd>
            <dt>Transactions</dt>
            <dd>{Math.max(batches, 1)}</dd>
            <dt>Each lock holds</dt>
            <dd>2 ADA min, returned on the final claim</dd>
          </dl>
          <ul className="rules" style={{ marginTop: 14 }}>
            <li>Enforced by IOG&apos;s ContractsLibrary vesting contract. Not even you can take the tokens back early.</li>
            <li>Only the named recipient can claim, and only what has vested.</li>
            <li>A year after the schedule ends, you can recover anything nobody claimed.</li>
          </ul>
          {problems.length > 0 && connected && (
            <ul className="error" style={{ paddingLeft: 18, margin: "12px 0 0" }}>
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          <button
            className="btn"
            style={{ width: "100%", marginTop: 16 }}
            disabled={!connected || problems.length > 0 || busy || finished}
            onClick={submit}
          >
            {!connected
              ? "Connect a wallet"
              : busy
                ? "Working…"
                : batches > 1
                  ? `${COPY[kind].button} (${batches} transactions)`
                  : COPY[kind].button}
          </button>
          {error && <p className="error">{error}</p>}
          {steps.length > 0 && (
            <div style={{ marginTop: 14 }}>
              {steps.map((s, i) => (
                <div key={i} className="small" style={{ display: "flex", justifyContent: "space-between", padding: "6px 0" }}>
                  <span>
                    Transaction {i + 1}: {s.state === "waiting" ? "waiting" : s.state === "signing" ? "sign in your wallet" : s.state === "confirming" ? "confirming on chain" : s.state === "done" ? "on chain ✓" : "failed"}
                  </span>
                  {s.txHash && (
                    <a className="mono" href={`${explorer}/tx/${s.txHash}`} target="_blank" rel="noreferrer">
                      {short(s.txHash, 5)}
                    </a>
                  )}
                </div>
              ))}
              {steps.find((s) => s.error) && <p className="error">{steps.find((s) => s.error)!.error}</p>}
            </div>
          )}
          {finished && token && (
            <div className="verdict ok" style={{ marginTop: 14, padding: 16 }}>
              <span className="verdict-icon">✓</span>
              <div className="small">
                {COPY[kind].done}. <Link href={`/token/${token.policyId}`}>Open the token dashboard</Link> to share the
                proof.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
