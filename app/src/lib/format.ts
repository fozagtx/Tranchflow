// Display helpers. Amounts arrive as decimal strings (bigint-safe).

export function amount(value: string | bigint): string {
  const s = typeof value === "bigint" ? value.toString() : value;
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** `part` as a percentage of `whole`, to at most two decimals. */
export function percent(part: string | bigint, whole: string | bigint): string {
  const p = BigInt(part);
  const w = BigInt(whole);
  if (w === 0n) return "0%";
  const bps = Number((p * 10000n) / w);
  const pct = bps / 100;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(2)}%`;
}

export function ada(lovelace: string | bigint): string {
  const l = BigInt(lovelace);
  const whole = l / 1_000_000n;
  const frac = (l % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return `${amount(whole)}${frac ? `.${frac}` : ""} ADA`;
}

export function date(ms: number): string {
  return new Date(ms).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  });
}

export function duration(ms: number): string {
  const abs = Math.abs(ms);
  const day = 86_400_000;
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (abs >= 365 * day) return unit(+(abs / (365 * day)).toFixed(1), "year");
  if (abs >= 60 * day) return unit(Math.round(abs / (30 * day)), "month");
  if (abs >= day) return unit(Math.round(abs / day), "day");
  if (abs >= 3_600_000) return unit(Math.round(abs / 3_600_000), "hour");
  return unit(Math.max(1, Math.round(abs / 60_000)), "minute");
}

export function short(hash: string, keep = 8): string {
  return hash.length <= keep * 2 + 1 ? hash : `${hash.slice(0, keep)}…${hash.slice(-keep)}`;
}

export const explorer = (process.env.NEXT_PUBLIC_EXPLORER_URL ?? "https://preprod.cexplorer.io").replace(/\/$/, "");
