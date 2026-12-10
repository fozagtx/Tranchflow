import { describe, expect, it } from "vitest";

import {
  type AllocationSpec,
  amountOf,
  DAY_MS,
  earnsBadge,
  scheduleAllocations,
  validateSpecs,
  vestedAt,
} from "./schedule.js";

const KEY = "ab".repeat(28);
const team: AllocationSpec = {
  label: "Team",
  beneficiary: KEY,
  bps: 2000,
  cliffMs: 90 * DAY_MS,
  durationMs: 365 * DAY_MS,
};
const advisors: AllocationSpec = { ...team, label: "Advisors", bps: 500 };

describe("schedule", () => {
  it("maps cliff and duration to start, end and recovery times", () => {
    const [a] = scheduleAllocations([team], 1_000_000n, 1_000, 10 * DAY_MS);
    expect(a!.startTime).toBe(1_000 + 90 * DAY_MS);
    expect(a!.endTime).toBe(1_000 + 90 * DAY_MS + 365 * DAY_MS);
    expect(a!.recoveryTime).toBe(a!.endTime + 10 * DAY_MS);
  });

  it("turns basis points into amounts that never exceed the supply", () => {
    expect(amountOf(1_000_000n, 2000)).toBe(200_000n);
    expect(amountOf(3n, 3333)).toBe(0n);
    const all = scheduleAllocations(
      [team, advisors, { ...team, bps: 7500 }],
      999_999n,
      0,
    );
    const sum = all.reduce((s, a) => s + a.amount, 0n);
    expect(sum).toBeLessThanOrEqual(999_999n);
    expect(sum).toBe(amountOf(999_999n, 2000) + amountOf(999_999n, 500) + amountOf(999_999n, 7500));
  });

  it("rejects invalid schedules", () => {
    expect(validateSpecs([], 1n)).toContain("Add at least one locked allocation.");
    expect(validateSpecs([team], 0n)).toContain("Total supply must be positive.");
    expect(validateSpecs([{ ...team, bps: 6000 }, { ...team, bps: 5000 }], 100n).join()).toMatch(/more than 100/);
    expect(validateSpecs([{ ...team, durationMs: 0 }], 100n).join()).toMatch(/duration/);
    expect(validateSpecs([{ ...team, cliffMs: -1 }], 100n).join()).toMatch(/cliff/);
    expect(validateSpecs([{ ...team, beneficiary: "addr_test1..." }], 100n).join()).toMatch(/key hash/);
    expect(validateSpecs([team, team, team, team, team], 100n).join()).toMatch(/At most 4/);
    expect(validateSpecs([{ ...team, bps: 1 }], 10n).join()).toMatch(/rounds to zero/);
    expect(() => scheduleAllocations([], 1n, 0)).toThrow();
  });

  it("vests linearly, floored, from start to end", () => {
    expect(vestedAt(100n, 10, 20, 10)).toBe(0n);
    expect(vestedAt(100n, 10, 20, 15)).toBe(50n);
    expect(vestedAt(100n, 10, 20, 13)).toBe(30n);
    expect(vestedAt(7n, 0, 3, 1)).toBe(2n);
    expect(vestedAt(100n, 10, 20, 25)).toBe(100n);
  });

  it("awards the badge only for enough locked for long enough", () => {
    const launch = 0;
    const big = scheduleAllocations([{ ...team, bps: 6000 }], 1000n, launch);
    expect(earnsBadge(big, 1000n, launch)).toBe(true);
    const small = scheduleAllocations([{ ...team, bps: 2000 }], 1000n, launch);
    expect(earnsBadge(small, 1000n, launch)).toBe(false);
    const short = scheduleAllocations(
      [{ ...team, bps: 6000, cliffMs: 0, durationMs: 30 * DAY_MS }],
      1000n,
      launch,
    );
    expect(earnsBadge(short, 1000n, launch)).toBe(false);
  });
});
