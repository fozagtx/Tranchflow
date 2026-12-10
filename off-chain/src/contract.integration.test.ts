import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import {
  type BuiltTx,
  cst,
  type IEvaluator,
  MeshWallet,
  type NetworkInput,
  output,
  type PartEntry,
  spend,
  TxBuilder,
  validity,
  YaciProvider,
} from "@meshsdk/core";
import {
  authorizationParts,
  cancelRedeemer,
  claimRedeemer,
  requiredRemainder,
  type VestingDatum,
  vestingDatumToData,
  vestingScript,
} from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import {
  allocationStates,
  attemptEarlyWithdrawal,
  buildCancel,
  buildClaim,
  buildLaunch,
  earlyWithdrawalParts,
  fetchLocks,
  hasBlueprint,
  keyAddress,
  type Lock,
  lockDatum,
  MIN_OUTPUT_LOVELACE,
  paymentKeyHash,
  verifyTerms,
} from "./contract.js";
import { buildLocks, dateLock, LOCK_METADATA_LABEL, lockRecordFrom, specDatum, vestingSchedule } from "./locks.js";
import { resolveNetwork, waitForTx, waitUntil } from "./node.js";
import { chainTime, launchSettings, ProtocolSettings } from "./settings.js";

// End-to-end tests against a real local devnet (Yaci DevKit). They launch the
// Settings instance and tokens, then drive every vesting path the trust page
// talks about: a launch without the fee fails, early withdrawals fail (in the
// local evaluator and at the node), partial and full claims pay what has
// vested, a wrong beneficiary and a tampered datum fail, and only the locker
// can recover a lock, only after recovery time. They run only when a devnet is
// up (INDEXER_URL) and the blueprint is built; otherwise they skip.

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBlueprint();
const requireDevnet = (process.env.CARDANO_INIT_REQUIRE_DEVNET ?? "").trim() !== "";

if (requireDevnet && indexerUrl !== "" && !hasBlueprint()) {
  describe("Tranchflow on a Yaci devnet", () => {
    it("must run under CARDANO_INIT_REQUIRE_DEVNET (devnet is live)", () => {
      throw new Error("Devnet is live but no bundled blueprint: build on-chain first.");
    });
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const LAUNCH_FEE = 100_000_000n;
const SUPPLY = 1_000_000n;

async function poll<T>(fn: () => Promise<T>, ok: (v: T) => boolean, tries = 60): Promise<T> {
  let last!: T;
  for (let i = 0; i < tries; i++) {
    last = await fn();
    if (ok(last)) return last;
    await wait(1000);
  }
  throw new Error("timed out waiting for the devnet");
}

async function fundedWallet(provider: YaciProvider): Promise<MeshWallet> {
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  await provider.addressTopup(address, "10"); // collateral
  await provider.addressTopup(address, "10000");
  await poll(() => provider.fetchAddressUTxOs(address), (u) => u.length >= 2);
  return wallet;
}

async function submit(built: BuiltTx, provider: YaciProvider): Promise<string> {
  await built.sign();
  await built.submit();
  await waitForTx(provider, built.txHash);
  return built.txHash;
}

async function devnet(provider: YaciProvider): Promise<NetworkInput> {
  return resolveNetwork(
    {
      network: "preview",
      networkId: 0,
      provider: { kind: "yaci", url: indexerUrl, adminUrl },
      mnemonic: [],
    },
    provider,
  );
}

/**
 * An evaluator that never runs the scripts and grants every redeemer a fixed
 * budget, so a transaction the validator would reject still gets built and
 * reaches the node, which must then refuse it itself.
 */
const TAGS: ("SPEND" | "MINT" | "CERT" | "REWARD" | "VOTE" | "PROPOSE")[] = [
  "SPEND",
  "MINT",
  "CERT",
  "REWARD",
  "VOTE",
  "PROPOSE",
];
const skipEvaluation: IEvaluator = {
  evaluateTx: async (txHex: string) =>
    (cst.deserializeTx(txHex).witnessSet().redeemers()?.values() ?? []).map((r) => ({
      tag: TAGS[r.tag()]!,
      index: Number(r.index()),
      budget: { mem: 1_000_000, steps: 1_000_000_000 },
    })),
};

/**
 * A claim with the continuing output written by hand: `datum` on the
 * continuation and `signer` as the authorizing key, so a test can lie about
 * either while keeping the rest of a correct claim.
 */
function claimWith(lock: Lock, now: number, unit: string, datum: VestingDatum, signer: string): PartEntry[] {
  const [rest] = requiredRemainder(lock.datum, now);
  return [
    spend.plutus({ utxo: lock.utxo, script: vestingScript(), redeemer: { data: claimRedeemer() } }),
    output({
      address: lock.utxo.output.address,
      value: { lovelace: MIN_OUTPUT_LOVELACE, [unit]: rest?.total ?? 0n },
      datum: { type: "inline", data: vestingDatumToData(datum) },
    }),
    ...authorizationParts({ kind: "key", hash: signer }, undefined),
    validity({ from: now }),
  ];
}

(canRun ? describe : describe.skip)("Tranchflow on a Yaci devnet", () => {
  it("locks at launch, rejects dishonest withdrawals, pays only what has vested", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);
    const team = await fundedWallet(provider);
    const advisor = await fundedWallet(provider);
    const stranger = await fundedWallet(provider);
    const teamAddress = await team.getChangeAddress();
    const strangerAddress = await stranger.getChangeAddress();
    const teamKey = paymentKeyHash(teamAddress);
    const advisorKey = paymentKeyHash(await advisor.getChangeAddress());
    const strangerKey = paymentKeyHash(strangerAddress);
    const network = await devnet(provider);
    const builder = new TxBuilder({ network, provider });

    // Settings: 100 ADA per launch, paid to the stranger's key so the fee
    // shows up as an output of its own.
    const settingsLaunch = await launchSettings({
      provider,
      wallet: stranger,
      network,
      applyDelay: 0,
      launchFee: LAUNCH_FEE,
      feeKeyHash: strangerKey,
    });
    await submit(settingsLaunch.built, provider);
    const settings = new ProtocolSettings({
      provider,
      wallet: stranger,
      network,
      deployment: settingsLaunch.deployment,
    });
    const { utxo: settingsUtxo, state } = await settings.fetch();
    expect(state.fee).toEqual({ launchFee: LAUNCH_FEE, feeKeyHash: strangerKey });

    // Team: 20 % to the team key, 30 s cliff, 60 s vesting. Advisors: 5 % to
    // the advisor key on a long schedule.
    const launchArgs = {
      builder,
      payer: team,
      ticker: "UNRUG",
      supply: SUPPLY,
      specs: [
        { label: "Team", beneficiary: teamKey, bps: 2000, cliffMs: 30_000, durationMs: 60_000 },
        { label: "Advisors", beneficiary: advisorKey, bps: 500, cliffMs: 30_000, durationMs: 600_000 },
      ],
      settings: { utxo: settingsUtxo, ref: settings.ref, fee: state.fee },
      networkId: 0 as const,
      recoveryGraceMs: 30_000,
      ttlMs: 60_000,
    };

    // A launch that skips the fee is rejected by the launch policy.
    await expect(
      buildLaunch({
        ...launchArgs,
        now: await chainTime(provider),
        settings: { ...launchArgs.settings, fee: { ...state.fee, launchFee: 0n } },
      }),
    ).rejects.toThrow();

    // The honest launch: mints, pays the fee, locks both allocations.
    const launched = await buildLaunch({ ...launchArgs, now: await chainTime(provider) });
    const launchTx = await submit(launched.built, provider);
    const { terms, policyId, unit } = launched;
    expect(verifyTerms(terms, policyId)).toBe(true);

    const launchOutputs = await provider.fetchUTxOs(launchTx);
    const fee = launchOutputs.find((u) => u.output.address === keyAddress(strangerKey, 0));
    expect(fee?.output.amount.find((a) => a.unit === "lovelace")?.quantity).toBe(LAUNCH_FEE.toString());

    const locks = await fetchLocks(provider, unit, 0);
    expect(locks).toHaveLength(2);
    const byKey = (key: string) => locks.find((l) => l.datum.beneficiary.hash === key)!;
    expect(byKey(teamKey).datum).toEqual(lockDatum(terms, policyId, terms.allocations[0]!));
    expect(byKey(teamKey).remaining).toBe(200_000n);
    expect(byKey(advisorKey).datum).toEqual(lockDatum(terms, policyId, terms.allocations[1]!));
    expect(byKey(advisorKey).remaining).toBe(50_000n);
    const unlocked = (await provider.fetchAddressUTxOs(teamAddress, unit)).reduce(
      (s, u) => s + BigInt(u.output.amount.find((a) => a.unit === unit)!.quantity),
      0n,
    );
    expect(unlocked).toBe(SUPPLY - 250_000n);

    const teamLock = async (): Promise<Lock | undefined> =>
      (await fetchLocks(provider, unit, 0)).find((l) => l.datum.beneficiary.hash === teamKey);
    const teamAlloc = terms.allocations[0]!;

    // Before the cliff, withdrawing everything is rejected: by the local
    // evaluator, and by the node when the evaluator is skipped.
    const early = await attemptEarlyWithdrawal({
      builder,
      payer: team,
      lock: (await teamLock())!,
      now: await chainTime(provider),
    });
    expect(early.rejected).toBe(true);
    const forced = await new TxBuilder({ network, provider, evaluator: skipEvaluation }).build(
      earlyWithdrawalParts((await teamLock())!, await chainTime(provider)),
      { payer: team },
    );
    await forced.sign();
    await expect(forced.submit()).rejects.toThrow();

    // Mid-schedule: still rejected.
    await waitUntil(provider, teamAlloc.startTime + 20_000);
    const midway = await attemptEarlyWithdrawal({
      builder,
      payer: team,
      lock: (await teamLock())!,
      now: await chainTime(provider),
    });
    expect(midway.rejected).toBe(true);

    // A wrong beneficiary signing a correct claim is rejected.
    {
      const lock = (await teamLock())!;
      const now = await chainTime(provider);
      await expect(
        builder.build(claimWith(lock, now, unit, lock.datum, strangerKey), { payer: stranger }),
      ).rejects.toThrow();
      // A tampered datum on the continuation is rejected, even when signed by
      // the beneficiary.
      const shortened = { ...lock.datum, endTime: lock.datum.startTime + 1 };
      await expect(
        builder.build(claimWith(lock, now, unit, shortened, teamKey), { payer: team }),
      ).rejects.toThrow();
      // The control: the same hand-built claim with the honest datum builds.
      await expect(
        builder.build(claimWith(lock, now, unit, lock.datum, teamKey), { payer: team }),
      ).resolves.toBeDefined();
    }

    // Partial claim after the cliff: pays the vested part, keeps the rest
    // locked under the same datum.
    const before = (await teamLock())!;
    const claimAt = await chainTime(provider);
    await submit(await buildClaim({ builder, payer: team, lock: before, now: claimAt }), provider);
    const after = (await teamLock())!;
    expect(after.remaining).toBeGreaterThan(0n);
    expect(after.remaining).toBeLessThan(before.remaining);
    expect(after.datum).toEqual(before.datum);
    const [teamState] = allocationStates(terms, policyId, await fetchLocks(provider, unit, 0), claimAt);
    expect(teamState!.locked).toBe(after.remaining);
    expect(teamState!.released).toBe(200_000n - after.remaining);

    // Cancel before recovery time is rejected, even for the locker.
    await expect(
      buildCancel({ builder, payer: team, lock: after, now: await chainTime(provider) }),
    ).rejects.toThrow();

    // Full claim after the end: the lock is emptied.
    await waitUntil(provider, teamAlloc.endTime + 2_000);
    await submit(
      await buildClaim({ builder, payer: team, lock: (await teamLock())!, now: await chainTime(provider) }),
      provider,
    );
    expect(await teamLock()).toBeUndefined();
  }, 900_000);

  it("lets only the locker recover a lock, and only after recovery time", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);
    const creator = await fundedWallet(provider);
    const stranger = await fundedWallet(provider);
    const creatorKey = paymentKeyHash(await creator.getChangeAddress());
    const network = await devnet(provider);
    const builder = new TxBuilder({ network, provider });
    const settingsLaunch = await launchSettings({
      provider,
      wallet: creator,
      network,
      applyDelay: 0,
      launchFee: 2_000_000n,
    });
    await submit(settingsLaunch.built, provider);
    const settings = new ProtocolSettings({
      provider,
      wallet: creator,
      network,
      deployment: settingsLaunch.deployment,
    });
    const { utxo, state } = await settings.fetch();
    const { built, unit } = await buildLaunch({
      builder,
      payer: creator,
      ticker: "RECOV",
      supply: 1000n,
      specs: [{ label: "Team", beneficiary: creatorKey, bps: 5000, cliffMs: 0, durationMs: 10_000 }],
      settings: { utxo, ref: settings.ref, fee: state.fee },
      now: await chainTime(provider),
      networkId: 0,
      recoveryGraceMs: 10_000,
      ttlMs: 30_000,
    });
    await submit(built, provider);
    const [lock] = await fetchLocks(provider, unit, 0);
    expect(lock).toBeDefined();

    // Before recovery time: rejected.
    await expect(
      buildCancel({ builder, payer: creator, lock: lock!, now: await chainTime(provider) }),
    ).rejects.toThrow();

    await waitUntil(provider, lock!.datum.recoveryTime + 2_000);
    // After it, someone other than the locker: rejected.
    await expect(
      builder.build(
        [
          spend.plutus({
            utxo: lock!.utxo,
            script: vestingScript(),
            redeemer: { data: cancelRedeemer() },
          }),
          ...authorizationParts(
            { kind: "key", hash: paymentKeyHash(await stranger.getChangeAddress()) },
            undefined,
          ),
          validity({ from: await chainTime(provider) }),
        ],
        { payer: stranger },
      ),
    ).rejects.toThrow();
    // The locker: recovered.
    await submit(
      await buildCancel({ builder, payer: creator, lock: lock!, now: await chainTime(provider) }),
      provider,
    );
    expect(await fetchLocks(provider, unit, 0)).toHaveLength(0);
  }, 600_000);

  it("locks an existing token for many recipients; nothing moves early; each claims on schedule", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);
    const creator = await fundedWallet(provider);
    const recipient = await fundedWallet(provider);
    const creatorAddress = await creator.getChangeAddress();
    const creatorKey = paymentKeyHash(creatorAddress);
    const recipientAddress = await recipient.getChangeAddress();
    const recipientKey = paymentKeyHash(recipientAddress);
    const network = await devnet(provider);
    const builder = new TxBuilder({ network, provider });

    // A token to lock: launched here, but buildLocks treats it like any other.
    const settingsLaunch = await launchSettings({ provider, wallet: creator, network, applyDelay: 0, launchFee: 2_000_000n });
    await submit(settingsLaunch.built, provider);
    const settings = new ProtocolSettings({ provider, wallet: creator, network, deployment: settingsLaunch.deployment });
    const { utxo, state } = await settings.fetch();
    const { built: minted, unit } = await buildLaunch({
      builder,
      payer: creator,
      ticker: "LOCKT",
      supply: 1_000_000n,
      specs: [{ label: "Team", beneficiary: creatorKey, bps: 100, cliffMs: 600_000, durationMs: 600_000 }],
      settings: { utxo, ref: settings.ref, fee: state.fee },
      now: await chainTime(provider),
      networkId: 0,
      recoveryGraceMs: 600_000,
      ttlMs: 30_000,
    });
    await submit(minted, provider);

    // One transaction, two recipients' worth of locks: a date lock and a vesting schedule.
    const now = await chainTime(provider);
    const specs = [
      dateLock(recipientKey, 300n, now + 40_000, "Date lock"),
      vestingSchedule(recipientKey, 200n, now, 5_000, 30_000, "Vesting"),
    ];
    const locked = await buildLocks({
      builder,
      payer: creator,
      unit,
      kind: "airdrop",
      name: "Test drop",
      specs,
      networkId: 0,
      now,
      recoveryGraceMs: 20_000,
    });
    const lockTx = await submit(locked.built, provider);
    expect(locked.total).toBe(500n);
    expect(locked.locker).toBe(creatorKey);

    // Each spec has its own vesting UTxO with exactly its datum and amount.
    const mine = async () => (await fetchLocks(provider, unit, 0)).filter((l) => l.datum.beneficiary.hash === recipientKey);
    const locks = await mine();
    expect(locks).toHaveLength(2);
    for (const spec of specs) {
      const lock = locks.find((l) => l.datum.endTime === spec.endTime)!;
      expect(lock.datum).toEqual(specDatum(unit, creatorKey, spec, 20_000));
      expect(lock.remaining).toBe(spec.amount);
    }

    // The transaction describes itself in metadata 7415.
    const rows: { label: string; json_metadata: unknown }[] = await provider.get(`txs/${lockTx}/metadata`);
    const record = lockRecordFrom(rows.find((r) => String(r.label) === String(LOCK_METADATA_LABEL))?.json_metadata);
    expect(record).toEqual({ v: 1, kind: "airdrop", name: "Test drop", unit, count: 2 });

    // Before the unlock date, taking the date lock is rejected.
    const dateLockUtxo = () => mine().then((ls) => ls.find((l) => l.datum.endTime === specs[0]!.endTime));
    const early = await attemptEarlyWithdrawal({ builder, payer: recipient, lock: (await dateLockUtxo())!, now: await chainTime(provider) });
    expect(early.rejected).toBe(true);

    // After it, the recipient claims all 300 and the lock is gone.
    await waitUntil(provider, specs[0]!.endTime + 2_000);
    await submit(await buildClaim({ builder, payer: recipient, lock: (await dateLockUtxo())!, now: await chainTime(provider) }), provider);
    expect(await dateLockUtxo()).toBeUndefined();
    const held = (await provider.fetchAddressUTxOs(recipientAddress, unit)).reduce(
      (s, u) => s + BigInt(u.output.amount.find((a) => a.unit === unit)?.quantity ?? "0"),
      0n,
    );
    expect(held).toBe(300n);
  }, 600_000);
});

