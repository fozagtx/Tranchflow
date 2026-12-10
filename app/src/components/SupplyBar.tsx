import { amount, percent } from "@/lib/format";

/** Locked, released (claimed or recovered) and never-locked shares of the supply. */
export function SupplyBar({
  supply,
  locked,
  released,
  unlocked,
}: {
  supply: string;
  locked: string;
  released: string;
  unlocked: string;
}) {
  const w = (v: string) => percent(v, supply);
  return (
    <div>
      <div className="bar" aria-hidden>
        <span style={{ width: w(locked), background: "var(--locked)" }} />
        <span style={{ width: w(released), background: "var(--released)" }} />
        <span style={{ width: w(unlocked), background: "var(--unlocked)" }} />
      </div>
      <div className="legend">
        <span>
          <i style={{ background: "var(--locked)" }} />
          Locked in vesting <b className="mono">{w(locked)}</b> · <span className="mono">{amount(locked)}</span>
        </span>
        <span>
          <i style={{ background: "var(--released)" }} />
          Left the lock (claimed) <b className="mono">{w(released)}</b>
        </span>
        <span>
          <i style={{ background: "var(--unlocked)", border: "1px solid var(--line-strong)" }} />
          Never locked <b className="mono">{w(unlocked)}</b>
        </span>
      </div>
    </div>
  );
}
