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

const STORY = [
  { who: "Ana backs a launch", what: "Her 1,000 tokens are locked until 1 June", holder: "Ana", state: "Locked" },
  { who: "She gets 1,000 DEMO.20270601", what: "One date token for every locked token", holder: "Ana", state: "Hers to keep or sell" },
  { who: "Ana sells them to Ben in March", what: "The real tokens have not moved", holder: "Ben", state: "Still locked" },
  { who: "On 1 June, Ben swaps them", what: "Date tokens in, real tokens out, one for one", holder: "Ben", state: "Has 1,000 DEMO" },
];

/** One tranche token's life: minted against a lock, sold, then swapped for the real tokens. */
function TradePanel() {
  const at = useBeat(STORY.length, 2600);
  const now = STORY[at]!;
  return (
    <>
      <div className="lp-panel-top">
        <h3>Sell before the unlock</h3>
        <span className="pill">Example</span>
      </div>
      <ol className="lp-story">
        {STORY.map((s, i) => (
          <li key={s.who} className={i === at ? "on" : undefined}>
            <span>{i + 1}</span>
            <div>
              <b>{s.who}</b>
              <small>{s.what}</small>
            </div>
          </li>
        ))}
      </ol>
      <div className="lp-total">
        <span>{now.holder}</span>
        <strong>{now.state}</strong>
      </div>
    </>
  );
}

function SwapPanel() {
  const open = useBeat(2, 2600) === 1;
  return (
    <>
      <div className="lp-panel-top">
        <h3>Swap on the day</h3>
        <span className="pill">Example</span>
      </div>
      <div className="lp-try">
        <div>
          <p>You hand in</p>
          <strong>1,000 DEMO.20270601</strong>
        </div>
        <div>
          <p>{open ? "From 1 June 2027" : "Before 1 June 2027"}</p>
          <strong className={open ? "lp-yes" : "lp-no"}>{open ? "You get 1,000 DEMO" : "Rejected: too early"}</strong>
        </div>
        <p className="lp-ink-note">Whoever holds the date tokens can swap them. They are burned as the real tokens come out.</p>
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

/** Four panels that open one at a time. `tokens` is null while the chain is being read, or when it cannot be. */
export function HeroPanels({ tokens }: { tokens: LockedToken[] | null }) {
  const [active, setActive] = useState(0);
  const panels: { title: string; icon: IconName; content: ReactNode }[] = [
    { title: "Sell before unlock", icon: "trade", content: <TradePanel /> },
    { title: "Swap on the day", icon: "swap", content: <SwapPanel /> },
    { title: "Locked right now", icon: "lock", content: <LivePanel tokens={tokens} /> },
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
