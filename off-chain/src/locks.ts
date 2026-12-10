// Token operations on any existing token, all on the ContractsLibrary linear
// vesting contract: token locks (everything unlocks on one date), vesting
// schedules (cliff then linear), airdrops (many recipients, instant or vested)
// and payment streams. They differ only in their schedules and in how many
// recipients one transaction serves; the contract enforces every one the same way.

import { metadata, output, type PartEntry, type Payer, type TxBuilder, validity } from "@meshsdk/core";
import { lockParts, type VestingDatum } from "@contracts-library/meshjs";

import { keyAddress, MIN_OUTPUT_LOVELACE, paymentKeyHash } from "./contract.js";
import { DAY_MS, DEFAULT_RECOVERY_GRACE_MS } from "./schedule.js";

/** Metadata label for a Tranchflow lock record (7414 is a launch). */
export const LOCK_METADATA_LABEL = 7415;

/** Most lock outputs one transaction carries; larger lists are batched. */
export const LOCKS_PER_TX = 30;

export type LockKind = "lock" | "vesting" | "airdrop" | "payment";

/** One recipient's schedule. Times are POSIX milliseconds. */
export type LockSpec = {
  /** Payment key hash of whoever may claim. */
  beneficiary: string;
  amount: bigint;
  /** Nothing vests before this. */
  startTime: number;
  /** Everything has vested by this. Must be after `startTime`. */
  endTime: number;
  /** Optional row label (an investor name, a wallet tag). Off-chain only. */
  label?: string;
};

/** A lock that releases everything at `unlockMs` and nothing before. */
export function dateLock(beneficiary: string, amount: bigint, unlockMs: number, label?: string): LockSpec {
  // The contract needs start < end: one millisecond of linear vesting ending
  // at the unlock time is the same as a single unlock at that time.
  return { beneficiary, amount, startTime: unlockMs - 1, endTime: unlockMs, label };
}

/** A cliff then linear schedule starting at `fromMs`. */
export function vestingSchedule(
  beneficiary: string,
  amount: bigint,
  fromMs: number,
  cliffMs: number,
  durationMs: number,
  label?: string,
): LockSpec {
  const startTime = fromMs + cliffMs;
  return { beneficiary, amount, startTime, endTime: startTime + Math.max(1, durationMs), label };
}

/** Everything wrong with a batch of lock specs, as plain sentences. */
export function validateLocks(unit: string, specs: LockSpec[], now: number): string[] {
  const problems: string[] = [];
  if (!/^[0-9a-f]{56}([0-9a-f]{2}){0,32}$/.test(unit)) problems.push("Pick a native token to lock (not ADA).");
  if (specs.length === 0) problems.push("Add at least one recipient.");
  specs.forEach((s, i) => {
    const row = s.label || `Row ${i + 1}`;
    if (!/^[0-9a-f]{56}$/.test(s.beneficiary)) problems.push(`${row}: the recipient is not a payment key.`);
    if (s.amount <= 0n) problems.push(`${row}: the amount must be positive.`);
    if (!(s.startTime < s.endTime)) problems.push(`${row}: the schedule must end after it starts.`);
    if (s.endTime <= now) problems.push(`${row}: the unlock date is already past.`);
  });
  return problems;
}

/** Split a list into transaction-sized batches. */
export function batches<T>(items: T[], size = LOCKS_PER_TX): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** The library datum for one spec. */
export function specDatum(unit: string, locker: string, spec: LockSpec, graceMs: number): VestingDatum {
  return {
    beneficiary: { kind: "key", hash: spec.beneficiary },
    locker: { kind: "key", hash: locker },
    vesting: [{ policyId: unit.slice(0, 56), assetName: unit.slice(56), total: spec.amount }],
    startTime: spec.startTime,
    endTime: spec.endTime,
    recoveryTime: spec.endTime + graceMs,
  };
}

/** What a lock transaction publishes about itself, in metadata 7415. */
export type LockRecord = { v: 1; kind: LockKind; name: string; unit: string; count: number };

/**
 * The record as written on chain. Metadata strings are capped at 64 bytes and
 * a unit (56 hex of policy + up to 64 of asset name) is longer, so the policy
 * id and asset name go in separate fields.
 */
export function lockRecordMetadata(r: LockRecord) {
  return { v: r.v, kind: r.kind, name: r.name, policy: r.unit.slice(0, 56), asset: r.unit.slice(56), count: r.count };
}

/** Metadata strings are capped at 64 bytes. */
function clip(text: string, max = 60): string {
  let out = "";
  for (const ch of text) {
    if (new TextEncoder().encode(out + ch).length > max) break;
    out += ch;
  }
  return out;
}

export function lockRecordFrom(value: unknown): LockRecord | null {
  const v = value as (Partial<LockRecord> & { policy?: unknown; asset?: unknown }) | null;
  if (!v || Number(v.v) !== 1) return null;
  // On chain: policy + asset. A single `unit` string is also read, for short units.
  const unit =
    typeof v.policy === "string" && /^[0-9a-f]{56}$/.test(v.policy)
      ? v.policy + (typeof v.asset === "string" ? v.asset : "")
      : typeof v.unit === "string"
        ? v.unit
        : null;
  if (!unit) return null;
  if (!["lock", "vesting", "airdrop", "payment"].includes(String(v.kind))) return null;
  return { v: 1, kind: v.kind as LockKind, name: String(v.name ?? ""), unit, count: Number(v.count ?? 0) };
}

export type LockRequest = {
  builder: TxBuilder;
  payer: Payer;
  /** Policy id + asset name (hex) of the token being locked. */
  unit: string;
  kind: LockKind;
  /** A short public name for the lock ("Team", "Seed round", "Dev wallet"). */
  name: string;
  /** At most LOCKS_PER_TX; batch longer lists with `batches`. */
  specs: LockSpec[];
  networkId: number;
  now: number;
  /** Time after `endTime` before the locker may recover unclaimed tokens. */
  recoveryGraceMs?: number;
  /** Optional flat platform fee in lovelace, paid to `feeKeyHash`. */
  fee?: { lovelace: bigint; feeKeyHash: string };
};

/**
 * One transaction that locks `unit` for every spec, each in its own vesting
 * UTxO with its own beneficiary and schedule. The connected wallet is the
 * locker, so only it can recover what a beneficiary never claims, and only
 * after the recovery time.
 */
export async function buildLocks(r: LockRequest) {
  if (r.specs.length > LOCKS_PER_TX) throw new Error(`At most ${LOCKS_PER_TX} recipients per transaction`);
  const problems = validateLocks(r.unit, r.specs, r.now);
  if (problems.length > 0) throw new Error(problems.join(" "));
  const { changeAddress } = await r.builder.readPayer(r.payer);
  const locker = paymentKeyHash(changeAddress);
  const grace = r.recoveryGraceMs ?? DEFAULT_RECOVERY_GRACE_MS;

  const record: LockRecord = { v: 1, kind: r.kind, name: clip(r.name), unit: r.unit, count: r.specs.length };
  const parts: PartEntry[] = [
    ...r.specs.flatMap((spec) =>
      lockParts({
        datum: specDatum(r.unit, locker, spec, grace),
        lockAssets: [
          { unit: "lovelace", quantity: MIN_OUTPUT_LOVELACE.toString() },
          { unit: r.unit, quantity: spec.amount.toString() },
        ],
        minUtxoLovelace: MIN_OUTPUT_LOVELACE,
        networkId: r.networkId,
      }),
    ),
    validity({ until: r.now + 15 * 60 * 1000 }),
    metadata({ metadataLabel: LOCK_METADATA_LABEL, value: lockRecordMetadata(record) }),
  ];
  if (r.fee && r.fee.lovelace > 0n) {
    parts.push(
      output({
        address: keyAddress(r.fee.feeKeyHash, r.networkId),
        value: { lovelace: r.fee.lovelace },
        label: "fee",
      }),
    );
  }
  const built = await r.builder.build(parts, { payer: r.payer });
  const total = r.specs.reduce((s, x) => s + x.amount, 0n);
  return { built, locker, record, total };
}

/** Parse "addr_or_keyhash, amount[, label]" lines (an airdrop or vesting CSV). */
export function parseRecipients(csv: string): { rows: { recipient: string; amount: bigint; label?: string }[]; errors: string[] } {
  const rows: { recipient: string; amount: bigint; label?: string }[] = [];
  const errors: string[] = [];
  csv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .forEach((line, i) => {
      const [who, amt, ...rest] = line.split(/[,;\t]/).map((c) => c.trim());
      if (i === 0 && amt !== undefined && !/^\d+$/.test(amt)) return; // header row
      let recipient = who ?? "";
      try {
        if (recipient.startsWith("addr")) recipient = paymentKeyHash(recipient);
      } catch {
        errors.push(`Line ${i + 1}: not a Cardano address.`);
        return;
      }
      if (!/^[0-9a-f]{56}$/.test(recipient)) {
        errors.push(`Line ${i + 1}: not an address or payment key hash.`);
        return;
      }
      if (!amt || !/^\d+$/.test(amt) || BigInt(amt) <= 0n) {
        errors.push(`Line ${i + 1}: the amount must be a positive whole number.`);
        return;
      }
      rows.push({ recipient, amount: BigInt(amt), label: rest.join(" ") || undefined });
    });
  return { rows, errors };
}

export { DAY_MS };
