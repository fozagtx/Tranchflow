"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";

import { Icon, type IconName } from "@/components/Icon";
import type { LockedToken } from "@/components/LockedTokensTable";
import { amount, date } from "@/lib/format";

/** Counts 0, 1, 2 and round again. Rests on the last one for people who ask for less motion. */
function useBeat(count: number, ms: number) {
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setBeat(count - 1);
      return;
    }
    const timer = setInterval(() => setBeat((b) => (b + 1) % count), ms);
    return () => clearInterval(timer);
  }, [count, ms]);
  return beat;
}

function LivePanel({ tokens }: { tokens: LockedToken[] | null }) {
  const locks = tokens?.reduce((s, t) => s + t.locks, 0) ?? "–";
  return (
    <>
      <div className="lp-panel-top">
        <h3>Locked right now</h3>
        <span className="live">Live</span>
      </div>
      <ul className="lp-locks">
        {tokens?.slice(0, 4).map((t) => (
          <li key={t.policyId}>
            <Link href={`/token/${t.policyId}${t.hint ? `?tx=${t.hint}` : ""}`}>
              <span className="avatar">{t.ticker.slice(0, 2)}</span>
              <span>
                <b>${t.ticker}</b>
                <small>{t.nextUnlock ? `Next unlock ${date(t.nextUnlock).split(",")[0]}` : "All unlocked"}</small>
              </span>
              <span className="num">{amount(t.remaining)}</span>
            </Link>
          </li>
        ))}
        {!tokens && <li>Reading the chain…</li>}
        {tokens?.length === 0 && <li>Nothing is locked yet.</li>}
      </ul>
      <div className="lp-total">
        <span>Locks held by the contract</span>
        <strong>{locks}</strong>
      </div>
    </>
  );
}

const TOTAL = 900_000n;

/** A year going by on one example schedule: 3 months of nothing, then a ninth each month. */
function SchedulePanel() {
  const month = useBeat(13, 900);
  const open = Math.max(0, month - 3);
  return (
    <>
      <h3>Out bit by bit</h3>
      <p style={{ margin: "10px 0 0" }}>Example: 900,000 tokens, nothing for 3 months, then 9 months of release.</p>
      <div className="lp-months" aria-hidden="true">
        {Array.from({ length: 12 }, (_, i) => (
          <span key={i} className={i < month ? "on" : undefined} style={{ height: `${i < 3 ? 6 : 6 + ((i - 2) / 9) * 94}%` }} />
        ))}
      </div>
      <div className="lp-total">
        <span>{month === 0 ? "Day one" : `After month ${month}`}</span>
        <strong>{amount((TOTAL * BigInt(open)) / 9n)}</strong>
      </div>
    </>
  );
}

function EarlyPanel() {
  const late = useBeat(2, 2600) === 1;
  return (
    <>
      <h3>Nobody gets out early</h3>
      <div className="lp-try">
        <div>
          <p>{late ? "After the unlock date, the recipient claims" : "Before the unlock date, anyone tries to withdraw"}</p>
          <strong className={late ? "lp-yes" : "lp-no"}>{late ? "Allowed" : "Rejected"}</strong>
        </div>
        <div>
          <p>Who decides</p>
          <strong>The contract, not us</strong>
        </div>
      </div>
    </>
  );
}

/** Three panels that open one at a time. `tokens` is null while the chain is being read, or when it cannot be. */
export function HeroPanels({ tokens }: { tokens: LockedToken[] | null }) {
  const [active, setActive] = useState(0);
  const panels: { title: string; icon: IconName; content: ReactNode }[] = [
    { title: "Locked right now", icon: "lock", content: <LivePanel tokens={tokens} /> },
    { title: "Out bit by bit", icon: "vest", content: <SchedulePanel /> },
    { title: "Never early", icon: "shield", content: <EarlyPanel /> },
  ];
  return (
    <div className="lp-panels">
      {panels.map((p, i) => {
        const open = i === active;
        return (
          <section key={p.title} aria-label={p.title} className={open ? "lp-panel on" : "lp-panel"} onPointerEnter={(e) => e.pointerType === "mouse" && setActive(i)}>
            <div className="lp-panel-body" inert={!open}>
              {p.content}
            </div>
            <button type="button" className="lp-panel-tab" aria-expanded={open} tabIndex={open ? -1 : 0} onClick={() => setActive(i)}>
              <span className="lp-icon">
                <Icon name={p.icon} size={24} />
              </span>
              {p.title}
            </button>
          </section>
        );
      })}
    </div>
  );
}
