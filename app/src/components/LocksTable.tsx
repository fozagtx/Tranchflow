import { amount, date, duration, explorer, short } from "@/lib/format";
import type { LockRow } from "@/lib/types";

const KIND: Record<LockRow["kind"], string> = {
  launch: "Launch allocation",
  lock: "Token lock",
  vesting: "Vesting",
  airdrop: "Airdrop",
  payment: "Payment",
};

/** Every lock on a token, each row linkable as a proof (#lock-<tx>-<index>). */
export function LocksTable({ locks, now }: { locks: LockRow[]; now: number }) {
  return (
    <div className="card" style={{ padding: 0, overflow: "hidden" }}>
      <table className="table">
        <thead>
          <tr>
            <th>Lock</th>
            <th>Recipient</th>
            <th>Still locked</th>
            <th>Schedule</th>
            <th>Claimable now</th>
            <th>Proof</th>
          </tr>
        </thead>
        <tbody>
          {locks.map((l) => {
            const id = `lock-${l.txHash.slice(0, 16)}-${l.outputIndex}`;
            const isDate = l.endTime - l.startTime <= 1000;
            return (
              <tr key={id} id={id}>
                <td>
                  <b>{l.name || KIND[l.kind]}</b>
                  <span className="sub mono" style={{ display: "block", fontSize: 11.5, color: "var(--ink-3)" }}>
                    {KIND[l.kind]}
                  </span>
                </td>
                <td className="mono small">{short(l.beneficiary, 6)}</td>
                <td className="mono">
                  {amount(l.remaining)}
                  <span className="sub" style={{ display: "block", fontSize: 11.5, color: "var(--ink-3)" }}>
                    of {amount(l.total)}
                  </span>
                </td>
                <td className="small">
                  {isDate ? (
                    now < l.endTime ? (
                      <>Unlocks {date(l.endTime)}</>
                    ) : (
                      <>Unlocked {date(l.endTime)}</>
                    )
                  ) : now < l.startTime ? (
                    <>
                      Cliff until {date(l.startTime)}, then {duration(l.endTime - l.startTime)}
                    </>
                  ) : now < l.endTime ? (
                    <>Vesting until {date(l.endTime)}</>
                  ) : (
                    <>Fully vested</>
                  )}
                </td>
                <td className="mono">{amount(l.claimable)}</td>
                <td className="small">
                  <a href={`#${id}`}>link</a> ·{" "}
                  <a href={`${explorer}/tx/${l.txHash}`} target="_blank" rel="noreferrer">
                    tx
                  </a>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
