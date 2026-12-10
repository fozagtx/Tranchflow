import { describe, expect, it } from "vitest";

import {
  batches,
  dateLock,
  LOCKS_PER_TX,
  lockRecordFrom,
  lockRecordMetadata,
  parseRecipients,
  specDatum,
  validateLocks,
  vestingSchedule,
} from "./locks.js";
import { DAY_MS, vestedAt } from "./schedule.js";

const KEY = "ab".repeat(28);
const LOCKER = "cd".repeat(28);
const UNIT = "11".repeat(28) + "4445" + "4d4f"; // policy + "DEMO"
const NOW = 1_800_000_000_000;

describe("lock schedules", () => {
  it("a date lock releases nothing before the unlock time and everything at it", () => {
    const s = dateLock(KEY, 1_000n, NOW + DAY_MS);
    expect(s.endTime - s.startTime).toBe(1);
    expect(vestedAt(s.amount, s.startTime, s.endTime, NOW)).toBe(0n);
    expect(vestedAt(s.amount, s.startTime, s.endTime, NOW + DAY_MS - 2)).toBe(0n);
    expect(vestedAt(s.amount, s.startTime, s.endTime, NOW + DAY_MS)).toBe(1_000n);
  });

  it("a vesting schedule has a cliff, then releases linearly", () => {
    const s = vestingSchedule(KEY, 1_200n, NOW, 30 * DAY_MS, 120 * DAY_MS);
    expect(s.startTime).toBe(NOW + 30 * DAY_MS);
    expect(s.endTime).toBe(NOW + 150 * DAY_MS);
    expect(vestedAt(s.amount, s.startTime, s.endTime, NOW + 29 * DAY_MS)).toBe(0n);
    expect(vestedAt(s.amount, s.startTime, s.endTime, NOW + 90 * DAY_MS)).toBe(600n);
    expect(vestedAt(s.amount, s.startTime, s.endTime, NOW + 200 * DAY_MS)).toBe(1_200n);
  });

  it("a zero-length vesting period still ends after it starts", () => {
    const s = vestingSchedule(KEY, 5n, NOW, 0, 0);
    expect(s.endTime).toBeGreaterThan(s.startTime);
  });
});

describe("validateLocks", () => {
  const ok = dateLock(KEY, 10n, NOW + DAY_MS, "Team");

  it("accepts a well formed lock", () => {
    expect(validateLocks(UNIT, [ok], NOW)).toEqual([]);
  });

  it("rejects ADA, an empty list, bad keys, zero amounts, inverted and past schedules", () => {
    expect(validateLocks("lovelace", [ok], NOW).join(" ")).toMatch(/native token/);
    expect(validateLocks(UNIT, [], NOW).join(" ")).toMatch(/at least one recipient/);
    expect(validateLocks(UNIT, [{ ...ok, beneficiary: "xyz" }], NOW).join(" ")).toMatch(/payment key/);
    expect(validateLocks(UNIT, [{ ...ok, amount: 0n }], NOW).join(" ")).toMatch(/positive/);
    expect(validateLocks(UNIT, [{ ...ok, startTime: ok.endTime }], NOW).join(" ")).toMatch(/end after it starts/);
    expect(validateLocks(UNIT, [dateLock(KEY, 1n, NOW - 1)], NOW).join(" ")).toMatch(/already past/);
  });

  it("names the row in each problem", () => {
    const problems = validateLocks(UNIT, [{ ...ok, amount: -1n, label: "Investor A" }], NOW);
    expect(problems[0]).toMatch(/^Investor A:/);
  });
});

describe("specDatum", () => {
  it("encodes the recipient, the locker, the token and a recovery time after the end", () => {
    const s = vestingSchedule(KEY, 77n, NOW, DAY_MS, 10 * DAY_MS);
    const d = specDatum(UNIT, LOCKER, s, 365 * DAY_MS);
    expect(d.beneficiary).toEqual({ kind: "key", hash: KEY });
    expect(d.locker).toEqual({ kind: "key", hash: LOCKER });
    expect(d.vesting).toEqual([{ policyId: UNIT.slice(0, 56), assetName: UNIT.slice(56), total: 77n }]);
    expect(d.startTime).toBe(s.startTime);
    expect(d.endTime).toBe(s.endTime);
    expect(d.recoveryTime).toBe(s.endTime + 365 * DAY_MS);
  });
});

describe("batches", () => {
  it("splits long recipient lists into transactions of at most LOCKS_PER_TX", () => {
    const items = Array.from({ length: 71 }, (_, i) => i);
    const out = batches(items);
    expect(out.map((b) => b.length)).toEqual([LOCKS_PER_TX, LOCKS_PER_TX, 71 - 2 * LOCKS_PER_TX]);
    expect(out.flat()).toEqual(items);
  });
});

describe("lockRecordMetadata", () => {
  it("keeps every metadata string within Cardano's 64-byte limit, even for a long asset name", () => {
    const longUnit = "11".repeat(28) + "41".repeat(32); // 56 + 64 hex
    const onChain = lockRecordMetadata({ v: 1, kind: "lock", name: "LP", unit: longUnit, count: 1 });
    for (const v of Object.values(onChain)) if (typeof v === "string") expect(new TextEncoder().encode(v).length).toBeLessThanOrEqual(64);
    expect(lockRecordFrom(onChain)?.unit).toBe(longUnit);
  });
});

describe("lockRecordFrom", () => {
  it("reads a published lock record and rejects anything else", () => {
    expect(lockRecordFrom({ v: 1, kind: "airdrop", name: "Season 1", unit: UNIT, count: 30 })).toEqual({
      v: 1,
      kind: "airdrop",
      name: "Season 1",
      unit: UNIT,
      count: 30,
    });
    expect(lockRecordFrom({ v: 2, kind: "lock", unit: UNIT })).toBeNull();
    expect(lockRecordFrom({ v: 1, kind: "steal", unit: UNIT })).toBeNull();
    expect(lockRecordFrom(null)).toBeNull();
  });
});

describe("parseRecipients", () => {
  it("reads key hashes, skips a header and comments, keeps labels", () => {
    const { rows, errors } = parseRecipients(`recipient,amount,label\n# team\n${KEY}, 500, Alice\n${LOCKER};25`);
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      { recipient: KEY, amount: 500n, label: "Alice" },
      { recipient: LOCKER, amount: 25n, label: undefined },
    ]);
  });

  it("turns a bech32 address into its payment key", () => {
    const addr = "addr_test1qpcusl3p98cz62rfcdxrjqt39vkuad0ma28hxamkup0x8c0vyv4h9lst2pq9scue23zedz7sqska06v4pdpak5xh2rps8zx43a";
    const { rows } = parseRecipients(`${addr},1`);
    expect(rows[0]!.recipient).toMatch(/^[0-9a-f]{56}$/);
  });

  it("reports bad lines instead of guessing", () => {
    const { rows, errors } = parseRecipients(`${KEY},0\nnot-an-address,5\n${KEY},1.5`);
    expect(rows).toEqual([]);
    expect(errors).toHaveLength(3);
  });
});
