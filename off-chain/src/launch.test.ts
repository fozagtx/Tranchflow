import type { UTxO } from "@meshsdk/core";
import { serializeData } from "@meshsdk/core";
import { vestingDatumToData, vestingScriptAddress } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import {
  allocationStates,
  decodeVestingDatum,
  hasBlueprint,
  type LaunchTerms,
  type Lock,
  lockDatum,
  policyIdOf,
  termsFromMetadata,
  termsMetadata,
  vestingHash,
  verifyTerms,
} from "./contract.js";
import { DAY_MS, scheduleAllocations } from "./schedule.js";

const bundled = hasBlueprint();
const KEY = "ab".repeat(28);
const OTHER = "cd".repeat(28);

function terms(): LaunchTerms {
  return {
    tokenName: "554e525547",
    supply: 1_000_000n,
    seed: { txHash: "00".repeat(32), outputIndex: 0 },
    locker: KEY,
    allocations: scheduleAllocations(
      [
        { label: "Team", beneficiary: KEY, bps: 2000, cliffMs: DAY_MS, durationMs: 10 * DAY_MS },
        { label: "Advisors", beneficiary: OTHER, bps: 500, cliffMs: 2 * DAY_MS, durationMs: 20 * DAY_MS },
      ],
      1_000_000n,
      1_000_000,
    ),
    vestingHash: vestingHash(),
    settingsPolicy: "11".repeat(28),
    settingsTokenName: "73657474696e6773",
  };
}

function lockUtxo(datumCbor: string, unit: string, quantity: bigint, index = 0): UTxO {
  return {
    input: { txHash: "ff".repeat(32), outputIndex: index },
    output: {
      address: vestingScriptAddress(0),
      amount: [
        { unit: "lovelace", quantity: "2000000" },
        { unit, quantity: quantity.toString() },
      ],
      plutusData: datumCbor,
    },
  };
}

describe("launch terms", () => {
  it.runIf(bundled)("recomputes a stable policy id from the terms", () => {
    const id = policyIdOf(terms());
    expect(id).toMatch(/^[0-9a-f]{56}$/);
    expect(policyIdOf(terms())).toBe(id);
    expect(verifyTerms(terms(), id)).toBe(true);
  });

  it.runIf(bundled)("changes the policy id when any term changes", () => {
    const id = policyIdOf(terms());
    const t = terms();
    t.allocations[0]!.endTime += 1;
    expect(policyIdOf(t)).not.toBe(id);
    expect(verifyTerms(t, id)).toBe(false);
    expect(verifyTerms({ ...terms(), supply: 999_999n }, id)).toBe(false);
    expect(verifyTerms({ ...terms(), locker: OTHER }, id)).toBe(false);
  });

  it.runIf(bundled)("survives the metadata round trip", () => {
    const meta = termsMetadata(terms(), "UNRUG");
    expect(meta.terms.every((c) => c.length <= 64)).toBe(true);
    const back = termsFromMetadata(JSON.parse(JSON.stringify(meta)));
    expect(back.ticker).toBe("UNRUG");
    expect(back.terms).toEqual(terms());
    expect(verifyTerms(back.terms, policyIdOf(terms()))).toBe(true);
  });

  it("rejects metadata that is not a launch", () => {
    expect(() => termsFromMetadata({ v: 2, terms: [] })).toThrow();
    expect(() => termsFromMetadata({ hello: "world" })).toThrow();
  });
});

describe("locks", () => {
  it.runIf(bundled)("decodes the vesting datum the launch locks with", () => {
    const t = terms();
    const policyId = policyIdOf(t);
    const datum = lockDatum(t, policyId, t.allocations[0]!);
    const cbor = serializeData(vestingDatumToData(datum), "Mesh");
    expect(decodeVestingDatum(cbor)).toEqual(datum);
  });

  it.runIf(bundled)("counts only locks with the committed datum", () => {
    const t = terms();
    const policyId = policyIdOf(t);
    const unit = policyId + t.tokenName;
    const [team, advisors] = t.allocations;
    const cbor = (d: ReturnType<typeof lockDatum>) => serializeData(vestingDatumToData(d), "Mesh");
    const real = lockDatum(t, policyId, team!);
    // Someone else's lock of the same token with a forged, generous schedule.
    const fake = { ...real, endTime: real.startTime + 1 };
    const locks: Lock[] = [
      { utxo: lockUtxo(cbor(real), unit, 150_000n, 0), datum: real, remaining: 150_000n },
      { utxo: lockUtxo(cbor(fake), unit, 999n, 1), datum: fake, remaining: 999n },
    ];
    const midway = team!.startTime + (team!.endTime - team!.startTime) / 2;
    const [teamState, advisorState] = allocationStates(t, policyId, locks, midway);
    expect(teamState!.locked).toBe(150_000n);
    expect(teamState!.released).toBe(50_000n);
    expect(teamState!.vested).toBe(100_000n);
    expect(teamState!.claimable).toBe(50_000n);
    expect(teamState!.locks).toHaveLength(1);
    // The advisors' lock is missing from the chain: nothing counts as locked.
    expect(advisorState!.locked).toBe(0n);
    expect(advisorState!.amount).toBe(advisors!.amount);
  });
});
