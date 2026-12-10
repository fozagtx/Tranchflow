// Pure schedule math for Unrugged Launch: no chain access, no Node-only
// dependencies, safe in a browser.
//
// The contracts-library vesting contract has no cliff field. A launch maps a
// cliff and a duration onto its three times:
//
//   start_time    = launch + cliff          (nothing vests before it)
//   end_time      = start_time + duration   (everything has vested)
//   recovery_time = end_time + grace        (the locker may recover the rest)
//
// where `launch` is the upper bound of the launch transaction's validity range:
// the launch policy requires every start_time to be at or after it.

export const BPS = 10_000n;
export const DAY_MS = 86_400_000;
/** The most allocations one launch may lock. */
export const MAX_ALLOCATIONS = 4;
/** Default time after full vesting before the locker may recover the rest. */
export const DEFAULT_RECOVERY_GRACE_MS = 365 * DAY_MS;

/** One allocation as the wizard collects it. */
export type AllocationSpec = {
  /** A display label (self-declared, not on chain). */
  label: string;
  /** Payment key hash (hex, 56 chars) of whoever may claim. */
  beneficiary: string;
  /** Share of the supply in basis points (1 bps = 0.01 %). */
  bps: number;
  /** Time after launch before anything vests (ms). */
  cliffMs: number;
  /** Time from the end of the cliff until everything has vested (ms). */
  durationMs: number;
};

/** One allocation with its amount and absolute times, as the launch locks it. */
export type ScheduledAllocation = {
  label: string;
  beneficiary: string;
  amount: bigint;
  startTime: number;
  endTime: number;
  recoveryTime: number;
};

const KEY_HASH = /^[0-9a-f]{56}$/;

/**
 * Check a launch's allocations. Returns the problems found (empty when valid).
 * Mirrors what the launch policy enforces on chain, plus the UI's own limits.
 */
export function validateSpecs(
  specs: AllocationSpec[],
  supply: bigint,
): string[] {
  const problems: string[] = [];
  if (supply <= 0n) problems.push("Total supply must be positive.");
  if (specs.length === 0) problems.push("Add at least one locked allocation.");
  if (specs.length > MAX_ALLOCATIONS) {
    problems.push(`At most ${MAX_ALLOCATIONS} locked allocations.`);
  }
  let total = 0;
  specs.forEach((s, i) => {
    const name = s.label.trim() || `Allocation ${i + 1}`;
    if (!KEY_HASH.test(s.beneficiary.toLowerCase())) {
      problems.push(`${name}: the beneficiary must be a payment key hash.`);
    }
    if (!Number.isInteger(s.bps) || s.bps <= 0) {
      problems.push(`${name}: the share must be a positive whole number of basis points.`);
    }
    if (!Number.isFinite(s.cliffMs) || s.cliffMs < 0) {
      problems.push(`${name}: the cliff cannot be negative.`);
    }
    if (!Number.isFinite(s.durationMs) || s.durationMs <= 0) {
      problems.push(`${name}: the vesting duration must be positive.`);
    }
    total += s.bps;
  });
  if (total > Number(BPS)) {
    problems.push("The locked shares add up to more than 100 % of the supply.");
  }
  specs.forEach((s, i) => {
    if (supply > 0n && s.bps > 0 && amountOf(supply, s.bps) === 0n) {
      problems.push(`Allocation ${i + 1}: its share rounds to zero tokens.`);
    }
  });
  return problems;
}

/** The token amount of a share: floor(supply * bps / 10000). */
export function amountOf(supply: bigint, bps: number): bigint {
  return (supply * BigInt(bps)) / BPS;
}

/**
 * Turn the wizard's specs into the allocations a launch locks, with every
 * schedule starting at or after `launchMs` (the launch tx's validity upper
 * bound). Throws on invalid specs.
 */
export function scheduleAllocations(
  specs: AllocationSpec[],
  supply: bigint,
  launchMs: number,
  graceMs = DEFAULT_RECOVERY_GRACE_MS,
): ScheduledAllocation[] {
  const problems = validateSpecs(specs, supply);
  if (problems.length > 0) throw new Error(problems.join(" "));
  if (!(graceMs > 0)) throw new Error("The recovery grace must be positive.");
  return specs.map((s) => {
    const startTime = launchMs + s.cliffMs;
    const endTime = startTime + s.durationMs;
    return {
      label: s.label.trim(),
      beneficiary: s.beneficiary.toLowerCase(),
      amount: amountOf(supply, s.bps),
      startTime,
      endTime,
      recoveryTime: endTime + graceMs,
    };
  });
}

/** Units vested by `now`, mirroring the library's floored linear formula. */
export function vestedAt(
  total: bigint,
  startTime: number,
  endTime: number,
  now: number,
): bigint {
  if (now <= startTime) return 0n;
  if (now >= endTime) return total;
  return (total * BigInt(now - startTime)) / BigInt(endTime - startTime);
}

/** Thresholds for the Verified lock badge. */
export type BadgeThresholds = {
  /** Minimum share of the supply locked, in bps. */
  minLockedBps: number;
  /** Minimum length of the shortest schedule (cliff plus vesting), in days. */
  minDurationDays: number;
};

export const DEFAULT_BADGE: BadgeThresholds = {
  minLockedBps: 5000,
  minDurationDays: 180,
};

/**
 * Whether a verified launch earns the badge: enough of the supply locked, and
 * every schedule long enough. Computed only from on-chain terms, so it cannot
 * be bought without the lock.
 */
export function earnsBadge(
  allocations: ScheduledAllocation[],
  supply: bigint,
  launchMs: number,
  thresholds: BadgeThresholds = DEFAULT_BADGE,
): boolean {
  if (allocations.length === 0 || supply <= 0n) return false;
  const locked = allocations.reduce((sum, a) => sum + a.amount, 0n);
  const lockedBps = Number((locked * BPS) / supply);
  const shortestMs = Math.min(...allocations.map((a) => a.endTime - launchMs));
  return (
    lockedBps >= thresholds.minLockedBps &&
    shortestMs >= thresholds.minDurationDays * DAY_MS
  );
}
