"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { amount, date, short } from "@/lib/format";
import type { LaunchView } from "@/lib/types";

type Filter = "all" | "badge" | "cliff" | "vesting" | "done";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "badge", label: "Verified lock" },
  { key: "cliff", label: "In cliff" },
  { key: "vesting", label: "Vesting" },
  { key: "done", label: "Fully vested" },
];

function stage(l: LaunchView): Exclude<Filter, "all" | "badge"> {
  const starts = l.allocations.map((a) => a.startTime);
  const ends = l.allocations.map((a) => a.endTime);
  if (l.allocations.length === 0 || l.now >= Math.max(...ends)) return "done";
  if (l.now < Math.min(...starts)) return "cliff";
  return "vesting";
}

const bpsOf = (part: string, whole: string) => (BigInt(whole) === 0n ? 0 : Number((BigInt(part) * 10000n) / BigInt(whole)));
const pct = (bps: number) => `${(bps / 100).toFixed(bps % 100 ? 1 : 0)}%`;

export function Catalog({ launches, linkTx }: { launches: LaunchView[]; linkTx: boolean }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: launches.length, badge: 0, cliff: 0, vesting: 0, done: 0 };
    for (const l of launches) {
      c[stage(l)]++;
      if (l.badge) c.badge++;
    }
    return c;
  }, [launches]);

  const q = query.trim().toLowerCase();
  const rows = launches.filter(
    (l) =>
      (filter === "all" || (filter === "badge" ? l.badge : stage(l) === filter)) &&
      (!q || l.ticker.toLowerCase().includes(q) || l.policyId.startsWith(q)),
  );

  return (
    <div className="card" style={{ padding: 0, overflow: "hidden" }}>
      <div className="catalog-bar">
        <div className="tabs" role="tablist">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              role="tab"
              aria-selected={filter === f.key}
              className={filter === f.key ? "tab on" : "tab"}
              onClick={() => setFilter(f.key)}
            >
              {f.label} <span className="count">{counts[f.key]}</span>
            </button>
          ))}
        </div>
        <input
          className="input"
          style={{ maxWidth: 280, height: 38, borderRadius: 999 }}
          placeholder="Search ticker or policy id"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search launches"
        />
      </div>

      {rows.length === 0 ? (
        <p className="muted" style={{ padding: "28px 24px", margin: 0 }}>
          {launches.length === 0 ? "No launches on this network yet." : "Nothing matches this filter."}
        </p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Token</th>
              <th>Supply</th>
              <th>Locked now</th>
              <th>Claimed</th>
              <th>Status</th>
              <th>Fully vested</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => {
              const lockedBps = bpsOf(l.totals.locked, l.supply);
              const claimedBps = bpsOf(l.totals.released, l.supply);
              const st = stage(l);
              const nextCliff = Math.min(...l.allocations.map((a) => (a.startTime > l.now ? a.startTime : Infinity)));
              const href = `/token/${l.policyId}${linkTx ? `?tx=${l.launchTx}` : ""}`;
              return (
                <tr key={l.policyId}>
                  <td>
                    <Link href={href} className="token-cell">
                      <span className="avatar">{l.ticker.slice(0, 2)}</span>
                      <span>
                        <b>${l.ticker}</b>
                        {l.badge && <span className="badge" style={{ marginLeft: 8 }}>Verified lock</span>}
                        <span className="sub mono">{short(l.policyId, 6)}</span>
                      </span>
                    </Link>
                  </td>
                  <td className="mono">{amount(l.supply)}</td>
                  <td>
                    <div className="meter">
                      <span style={{ width: `${lockedBps / 100}%` }} />
                    </div>
                    <span className="mono small">{pct(lockedBps)}</span>
                  </td>
                  <td className="mono small">{pct(claimedBps)}</td>
                  <td>
                    {st === "cliff" && <span className="pill">Cliff until {date(nextCliff).split(",")[0]}</span>}
                    {st === "vesting" && <span className="pill good">Vesting</span>}
                    {st === "done" && <span className="pill">Fully vested</span>}
                  </td>
                  <td className="mono small">{date(Math.max(...l.allocations.map((a) => a.endTime)))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
