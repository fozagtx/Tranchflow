import type { UTxO } from "@meshsdk/core";
import { vestingDatumToData, vestingScriptAddress } from "@contracts-library/meshjs";
import { serializeData } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import {
  allocationStates,
  decodeVestingDatum,
  hasBlueprint,
  isTrancheSchedule,
  type LaunchTerms,
  type Lock,
  lockDatum,
  planRedemption,
  policyIdOf,
  redeemHash,
  termsFromMetadata,
  termsMetadata,
  trancheLocks,
  trancheName,
  utcDateDigits,
  verifyTerms,
  vestingHash,
} from "./contract.js";
import {
  addUtcMonths,
  DAY_MS,
  MAX_TRANCHES,
  nextUtcMidnight,
  scheduleAllocations,
  trancheCount,
  validateSpecs,
} from "./schedule.js";

const bundled = hasBlueprint();
const KEY = "ab".repeat(28);
const BUYER = "cd".repeat(28);
// 2027-01-15T12:00:00Z
const LAUNCH = Date.UTC(2027, 0, 15, 12);

const team = { label: "Team", beneficiary: KEY, bps: 2000, cliffMs: 90 * DAY_MS, durationMs: 365 * DAY_MS, team: true };
const seed = {
  label: "Seed",
  beneficiary: BUYER,
  bps: 1000,
  cliffMs: 30 * DAY_MS,
  durationMs: 180 * DAY_MS,
  tradable: true,
};

function terms(): LaunchTerms {
  return {
    tokenName: "535445414459", // STEADY
    supply: 1_000_000n,
    seed: { txHash: "00".repeat(32), outputIndex: 0 },
    locker: KEY,
    allocations: scheduleAllocations([team, seed], 1_000_000n, LAUNCH),
    vestingHash: vestingHash(),
    redeemHash: redeemHash(),
    settingsPolicy: "11".repeat(28),
    settingsTokenName: "73657474696e6773",
  };
}

describe("tranche schedule", () => {
  it("splits a tradable allocation into monthly 00:00 UTC date locks", () => {
    const tranches = scheduleAllocations([seed], 1_000_000n, LAUNCH).filter((a) => a.tradable);
    expect(tranches).toHaveLength(6);
    // Cliff ends 2027-02-14T12:00Z, so the first tranche opens 2027-02-15.
    expect(tranches[0]!.endTime).toBe(Date.UTC(2027, 1, 15));
    expect(tranches.map((t) => new Date(t.endTime).getUTCDate())).toEqual([15, 15, 15, 15, 15, 15]);
    for (const t of tranches) {
      expect(isTrancheSchedule(t.startTime, t.endTime)).toBe(true);
      expect(t.startTime).toBeGreaterThan(LAUNCH);
      expect(t.team).toBe(false);
    }
    expect(tranches.reduce((s, t) => s + t.amount, 0n)).toBe(100_000n);
  });

  it("gives the remainder to the last tranche", () => {
    const tranches = scheduleAllocations([{ ...seed, bps: 1 }], 1_000_003n, LAUNCH);
    // 100 tokens over 6 tranches: 16 x5, then 20.
    expect(tranches.map((t) => t.amount)).toEqual([16n, 16n, 16n, 16n, 16n, 20n]);
  });

  it("keeps team allocations as ordinary key locks", () => {
    const [t] = scheduleAllocations([team], 1_000_000n, LAUNCH);
    expect(t!.team).toBe(true);
    expect(t!.tradable).toBe(false);
    expect(t!.startTime).toBe(LAUNCH + team.cliffMs);
  });

  it("rejects a team allocation marked tradable", () => {
    expect(validateSpecs([{ ...team, tradable: true }], 1_000_000n).join(" ")).toMatch(/team allocation cannot be tradable/);
  });

  it(`caps a launch at ${MAX_TRANCHES} tranches`, () => {
    const long = { ...seed, durationMs: 400 * DAY_MS };
    expect(trancheCount(long.durationMs)).toBe(13);
    expect(validateSpecs([long], 1_000_000n).join(" ")).toMatch(/At most 12 monthly tranches/);
  });

  it("moves months by the calendar, clamping short months", () => {
    expect(addUtcMonths(Date.UTC(2027, 0, 31), 1)).toBe(Date.UTC(2027, 1, 28));
    expect(addUtcMonths(Date.UTC(2027, 10, 30), 2)).toBe(Date.UTC(2028, 0, 30));
    expect(nextUtcMidnight(Date.UTC(2027, 0, 1))).toBe(Date.UTC(2027, 0, 1));
    expect(nextUtcMidnight(Date.UTC(2027, 0, 1) + 1)).toBe(Date.UTC(2027, 0, 2));
  });
});

describe("launches made before tranche tokens", () => {
  it.runIf(bundled)("keep the policy id the previous code computed", () => {
    // Same terms run through commit 69293ec gave this policy id.
    const legacy: LaunchTerms = {
      tokenName: "554e525547",
      supply: 1_000_000n,
      seed: { txHash: "00".repeat(32), outputIndex: 0 },
      locker: KEY,
      allocations: scheduleAllocations(
        [{ label: "Team", beneficiary: KEY, bps: 2000, cliffMs: DAY_MS, durationMs: 10 * DAY_MS }],
        1_000_000n,
        1_000_000,
      ),
      vestingHash: vestingHash(),
      settingsPolicy: "11".repeat(28),
      settingsTokenName: "73657474696e6773",
    };
    expect(policyIdOf(legacy)).toBe("1cae41777e6c9a97ae5692e41df36f95d57a951fd401fc474d723349");
  });
});

describe("tranche tokens", () => {
  it("names a tranche token after its unlock day, as the contract does", () => {
    expect(utcDateDigits(Date.UTC(2027, 5, 1))).toBe("20270601");
    expect(utcDateDigits(Date.UTC(2024, 1, 29))).toBe("20240229");
    // Same vector as tranches.ak: STEADY + ".20270601".
    expect(Buffer.from(trancheName("535445414459", 1_811_808_000_000), "hex").toString()).toBe("STEADY.20270601");
  });

  it.runIf(bundled)("locks tradable tranches behind the redeem script", () => {
    const t = terms();
    const policy = policyIdOf(t);
    const tranche = t.allocations.find((a) => a.tradable)!;
    const datum = lockDatum(t, policy, tranche);
    expect(datum.beneficiary).toEqual({ kind: "script", hash: redeemHash() });
    expect(datum.locker).toEqual({ kind: "script", hash: redeemHash() });
    const key = lockDatum(t, policy, t.allocations.find((a) => a.team)!);
    expect(key.beneficiary).toEqual({ kind: "key", hash: KEY });
  });

  it.runIf(bundled)("commits the tradable flags and the redeem script to the policy id", () => {
    const id = policyIdOf(terms());
    expect(verifyTerms(terms(), id)).toBe(true);
    const flipped = terms();
    flipped.allocations[0]!.team = false;
    expect(policyIdOf(flipped)).not.toBe(id);
    expect(verifyTerms({ ...terms(), redeemHash: "77".repeat(28) }, id)).toBe(false);
    const back = termsFromMetadata(JSON.parse(JSON.stringify(termsMetadata(terms(), "STEADY")))).terms;
    expect(verifyTerms(back, id)).toBe(true);
    expect(back.allocations.filter((a) => a.tradable)).toHaveLength(6);
  });

  it.runIf(bundled)("finds the tranche locks of a launch and plans a redemption", () => {
    const t = terms();
    const policy = policyIdOf(t);
    const unit = policy + t.tokenName;
    const tranches = t.allocations.filter((a) => a.tradable);
    const locks: Lock[] = tranches.map((a, i) => {
      const datum = lockDatum(t, policy, a);
      const utxo: UTxO = {
        input: { txHash: "ee".repeat(32), outputIndex: i },
        output: {
          address: vestingScriptAddress(0),
          amount: [
            { unit: "lovelace", quantity: "2000000" },
            { unit, quantity: a.amount.toString() },
          ],
          plutusData: serializeData(vestingDatumToData(datum)),
        },
      };
      return { utxo, datum: decodeVestingDatum(utxo.output.plutusData!), remaining: a.amount };
    });
    const states = allocationStates(t, policy, locks, LAUNCH);
    const found = trancheLocks(states.filter((s) => s.tradable).flatMap((s) => s.locks));
    expect(found).toHaveLength(6);
    expect(new Set(found.map((l) => l.trancheUnit)).size).toBe(6);
    expect(found[0]!.trancheUnit).toBe(policy + trancheName(t.tokenName, tranches[0]!.endTime));

    const first = found.filter((l) => l.trancheUnit === found[0]!.trancheUnit);
    const plan = planRedemption(first, 1_000n);
    expect(plan).toEqual([{ lock: first[0], take: 1_000n, putBack: first[0]!.remaining - 1_000n }]);
    expect(() => planRedemption(first, first[0]!.remaining + 1n)).toThrow(/less than/);
    expect(() => planRedemption(found, 1n)).toThrow(/one tranche token at a time/);
  });
});
