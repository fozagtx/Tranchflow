import Link from "next/link";

import { amount, date, short } from "@/lib/format";

export type LockedToken = {
  policyId: string;
  ticker: string;
  locks: number;
  recipients: number;
  remaining: string;
  nextUnlock: number | null;
  /** Launch transaction when minted here; `hint` adds it to the link for indexers that need it. */
  mintedHere?: boolean;
  hint?: string;
};

/** Every token held in Tranchflow locks, read from the vesting contract. */
export function LockedTokensTable({ tokens }: { tokens: LockedToken[] }) {
  if (tokens.length === 0) {
    return <p className="card dash-empty">Nothing is locked on this network yet. The first lock shows up here.</p>;
  }
  return (
    <div className="card table-card">
      <table className="table">
        <thead>
          <tr>
            <th>
              <span className="live">Live</span>
            </th>
            <th>Still locked</th>
            <th>Locks</th>
            <th>Recipients</th>
            <th>Next unlock</th>
          </tr>
        </thead>
        <tbody>
          {tokens.map((t) => (
            <tr key={t.policyId}>
              <td>
                <Link href={`/token/${t.policyId}${t.hint ? `?tx=${t.hint}` : ""}`} className="token-cell">
                  <span className="avatar">{t.ticker.slice(0, 2)}</span>
                  <span>
                    <b>${t.ticker}</b>
                    {t.mintedHere && <span className="badge" style={{ marginLeft: 8 }}>Minted here</span>}
                    <span className="sub">{short(t.policyId, 6)}</span>
                  </span>
                </Link>
              </td>
              <td>
                <b>{amount(t.remaining)}</b>
              </td>
              <td>{t.locks}</td>
              <td>{t.recipients}</td>
              <td style={{ whiteSpace: "nowrap" }}>{t.nextUnlock ? date(t.nextUnlock).split(",")[0] : "All unlocked"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
