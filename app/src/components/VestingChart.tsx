// The schedule as a line: flat at zero until the cliff ends, straight up to
// the full amount at the end, with a "now" marker and how much has left the lock.

import { date } from "@/lib/format";

type Props = {
  launchedAt: number;
  startTime: number;
  endTime: number;
  amount: bigint;
  released: bigint;
  now: number;
};

export function VestingChart({ launchedAt, startTime, endTime, amount, released, now }: Props) {
  const W = 440;
  const H = 150;
  const pad = { l: 8, r: 8, t: 14, b: 26 };
  const t0 = Math.min(launchedAt, startTime);
  const t1 = endTime + (endTime - t0) * 0.08;
  const x = (t: number) => pad.l + ((t - t0) / (t1 - t0)) * (W - pad.l - pad.r);
  const y = (v: number) => H - pad.b - v * (H - pad.t - pad.b);
  const frac = amount === 0n ? 0 : Number((released * 1000n) / amount) / 1000;
  const nowX = x(Math.min(Math.max(now, t0), t1));
  const vestedNow = now <= startTime ? 0 : now >= endTime ? 1 : (now - startTime) / (endTime - startTime);

  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Vesting schedule">
      <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} stroke="var(--line-strong)" />
      <line x1={pad.l} x2={W - pad.r} y1={y(1)} y2={y(1)} stroke="var(--line)" strokeDasharray="3 4" />
      {/* vested area up to now */}
      <polygon
        points={`${x(startTime)},${y(0)} ${nowX},${y(vestedNow)} ${nowX},${y(0)}`}
        fill="var(--green-soft)"
        opacity={now > startTime ? 1 : 0}
      />
      <polyline
        points={`${x(t0)},${y(0)} ${x(startTime)},${y(0)} ${x(endTime)},${y(1)} ${x(t1)},${y(1)}`}
        fill="none"
        stroke="var(--ink)"
        strokeWidth={2}
      />
      {frac > 0 && (
        <line x1={pad.l} x2={W - pad.r} y1={y(frac)} y2={y(frac)} stroke="var(--released)" strokeDasharray="2 3" />
      )}
      <line x1={nowX} x2={nowX} y1={pad.t - 6} y2={y(0)} stroke="var(--green)" strokeWidth={1.5} />
      <text x={nowX + 4} y={pad.t} fontSize="11" fill="var(--green)" fontFamily="var(--mono)">
        now
      </text>
      <circle cx={x(startTime)} cy={y(0)} r={3} fill="var(--ink)" />
      <text x={pad.l} y={H - 8} fontSize="10.5" fill="var(--muted)" fontFamily="var(--mono)" textAnchor="start">
        launch
      </text>
      <text x={W - pad.r} y={H - 8} fontSize="10.5" fill="var(--muted)" fontFamily="var(--mono)" textAnchor="end">
        fully vested {date(endTime).split(",")[0]}
      </text>
    </svg>
  );
}
