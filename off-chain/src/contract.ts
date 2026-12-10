import {
  applyParamsToScript,
  type BuiltTx,
  type Data,
  deserializeAddress,
  deserializeDatum,
  type IFetcher,
  type ISubmitter,
  mConStr0,
  mConStr1,
  metadata,
  mint,
  output,
  type PartEntry,
  type Payer,
  pubKeyAddress,
  referenceInput,
  resolveScriptHash,
  serializeAddressObj,
  spend,
  stringToHex,
  type TxBuilder,
  type UTxO,
  validity,
} from "@meshsdk/core";
import {
  authorizationParts,
  cancelParts,
  claimParts,
  claimRedeemer,
  lockParts,
  type VestingDatum,
  vestingScript,
  vestingScriptAddress,
} from "@contracts-library/meshjs";

import { bundledBlueprint } from "./blueprint.generated.js";
import {
  type AllocationSpec,
  DEFAULT_RECOVERY_GRACE_MS,
  type ScheduledAllocation,
  scheduleAllocations,
  vestedAt,
} from "./schedule.js";

// Core, framework-agnostic bindings for Unrugged Launch. No Node-only
// dependencies: safe in a browser bundle and in a server route.
//
// A launch is one transaction that spends a seed UTxO, mints the whole supply
// under the `launch_token` policy, pays the launch fee, and locks every
// allocation in the contracts-library linear vesting contract. The policy is
// parameterised by all the launch terms (`LaunchTerms`), so its id commits to
// them. The terms also travel in the launch transaction's metadata under
// `LAUNCH_METADATA_LABEL`, which lets anyone fetch them, recompute the policy
// id, and so check them (`verifyTerms`).

/** Plutus language version of the validators. */
export const LANGUAGE_VERSION = "V3" as const;

/** Metadata label the launch terms are published under. */
export const LAUNCH_METADATA_LABEL = 7414;

/** Lovelace that rides along with each lock and with the remainder output. */
export const MIN_OUTPUT_LOVELACE = 2_000_000n;

/** How long a launch transaction stays valid after the chain's `now`. */
export const LAUNCH_TTL_MS = 15 * 60 * 1000;

/**
 * Shape of the CIP-57 blueprint produced by the on-chain `aiken build`. Only
 * the fields this library reads are named.
 */
export type Blueprint = {
  validators: { title: string; compiledCode: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

// Aiken prefixes validator titles with their module name, e.g.
// "launch.launch_token.mint". Match on the "<validator>.<purpose>" suffix.
export function findValidator(blueprint: Blueprint, suffix: string): string {
  const validator = blueprint.validators.find(
    (v) => v.title === suffix || v.title.endsWith(`.${suffix}`),
  );
  if (!validator) {
    const known = blueprint.validators.map((v) => v.title).join(", ");
    throw new Error(`Validator "${suffix}" not found in blueprint. Available: ${known}`);
  }
  return validator.compiledCode;
}

export { bundledBlueprint };

/** Whether a blueprint was bundled into this build. */
export function hasBlueprint(): boolean {
  return bundledBlueprint !== null;
}

/** The compiled `launch_token` policy, unparameterised. */
export function launchCompiledCode(): string {
  if (bundledBlueprint === null) {
    throw new Error(
      "No blueprint was bundled into this build. Build the on-chain component " +
        "(its `just build` writes ../blueprint/plutus.json), then the off-chain one.",
    );
  }
  return findValidator(bundledBlueprint, "launch_token.mint");
}

/** Reads the chain and submits. Every Mesh provider is both. */
export type ChainProvider = IFetcher & ISubmitter;

/** The Settings instance a launch reads its fee from. */
export type SettingsRef = {
  policyId: string;
  tokenName: string;
  address: string;
};

/** The UTxO holding the settings NFT, or undefined if it isn't on chain. */
export async function findSettingsUtxo(
  fetcher: IFetcher,
  settings: SettingsRef,
): Promise<UTxO | undefined> {
  const utxos = await fetcher.fetchAddressUTxOs(
    settings.address,
    settings.policyId + settings.tokenName,
  );
  return utxos.find((u) => u.output.plutusData !== undefined);
}

// ------------------------------------------------------------------ Terms

/** Every term of a launch: the `launch_token` policy's parameter. */
export type LaunchTerms = {
  /** Asset name (hex). */
  tokenName: string;
  supply: bigint;
  seed: { txHash: string; outputIndex: number };
  /** Payment key hash that may recover a lock's remainder after recovery. */
  locker: string;
  allocations: ScheduledAllocation[];
  /** Hash of the linear vesting validator the locks sit at. */
  vestingHash: string;
  settingsPolicy: string;
  settingsTokenName: string;
};

/** Hash of the contracts-library linear vesting validator. */
export function vestingHash(): string {
  const script = vestingScript();
  return resolveScriptHash(script.code, script.version);
}

const keyCredential = (hash: string): Data => mConStr0([hash]);

/** `LaunchConfig` as Plutus data, field for field as in launch.ak. */
export function termsToData(t: LaunchTerms): Data {
  return mConStr0([
    t.tokenName,
    t.supply,
    mConStr0([t.seed.txHash, t.seed.outputIndex]),
    keyCredential(t.locker),
    t.allocations.map((a) =>
      mConStr0([keyCredential(a.beneficiary), a.amount, a.startTime, a.endTime, a.recoveryTime]),
    ),
    t.vestingHash,
    t.settingsPolicy,
    t.settingsTokenName,
  ]);
}

/** The parameterised `launch_token` script. */
export function launchScript(terms: LaunchTerms) {
  return {
    code: applyParamsToScript(launchCompiledCode(), [termsToData(terms)], "Mesh"),
    version: LANGUAGE_VERSION,
  };
}

/** The policy id the terms commit to. */
export function policyIdOf(terms: LaunchTerms): string {
  const script = launchScript(terms);
  return resolveScriptHash(script.code, script.version);
}

/** The vesting datum an allocation is locked with. */
export function lockDatum(
  terms: LaunchTerms,
  policyId: string,
  allocation: ScheduledAllocation,
): VestingDatum {
  return {
    beneficiary: { kind: "key", hash: allocation.beneficiary },
    locker: { kind: "key", hash: terms.locker },
    vesting: [{ policyId, assetName: terms.tokenName, total: allocation.amount }],
    startTime: allocation.startTime,
    endTime: allocation.endTime,
    recoveryTime: allocation.recoveryTime,
  };
}

// ---------------------------------------------------------------- Metadata

type TermsJson = Omit<LaunchTerms, "supply" | "allocations"> & {
  supply: string;
  allocations: (Omit<ScheduledAllocation, "amount"> & { amount: string })[];
};

/** Terms as JSON text (bigints as decimal strings). */
export function termsToJson(t: LaunchTerms): string {
  const json: TermsJson = {
    ...t,
    supply: t.supply.toString(),
    allocations: t.allocations.map((a) => ({ ...a, amount: a.amount.toString() })),
  };
  return JSON.stringify(json);
}

/** Parse terms from JSON text. Throws on a malformed shape. */
export function termsFromJson(text: string): LaunchTerms {
  const j = JSON.parse(text) as TermsJson;
  const hex = (v: unknown, name: string) => {
    if (typeof v !== "string" || !/^[0-9a-f]*$/.test(v)) throw new Error(`Bad ${name}`);
    return v;
  };
  const int = (v: unknown, name: string) => {
    if (typeof v !== "number" || !Number.isSafeInteger(v)) throw new Error(`Bad ${name}`);
    return v;
  };
  if (!Array.isArray(j.allocations)) throw new Error("Bad allocations");
  return {
    tokenName: hex(j.tokenName, "tokenName"),
    supply: BigInt(j.supply),
    seed: { txHash: hex(j.seed?.txHash, "seed"), outputIndex: int(j.seed?.outputIndex, "seed") },
    locker: hex(j.locker, "locker"),
    allocations: j.allocations.map((a) => ({
      label: typeof a.label === "string" ? a.label.slice(0, 64) : "",
      beneficiary: hex(a.beneficiary, "beneficiary"),
      amount: BigInt(a.amount),
      startTime: int(a.startTime, "startTime"),
      endTime: int(a.endTime, "endTime"),
      recoveryTime: int(a.recoveryTime, "recoveryTime"),
    })),
    vestingHash: hex(j.vestingHash, "vestingHash"),
    settingsPolicy: hex(j.settingsPolicy, "settingsPolicy"),
    settingsTokenName: hex(j.settingsTokenName, "settingsTokenName"),
  };
}

const utf8Hex = (s: string) =>
  Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, "0")).join("");
const hexUtf8 = (h: string) =>
  new TextDecoder().decode(Uint8Array.from(h.match(/../g) ?? [], (b) => parseInt(b, 16)));

/**
 * The metadata value a launch publishes: the terms as UTF-8 hex in 64-char
 * strings (the ledger's limit per metadata string).
 */
export function termsMetadata(terms: LaunchTerms, ticker: string) {
  const hex = utf8Hex(termsToJson(terms));
  const chunks: string[] = [];
  for (let i = 0; i < hex.length; i += 64) chunks.push(hex.slice(i, i + 64));
  return { v: 1, ticker: ticker.slice(0, 32), terms: chunks };
}

/** Read the terms back from the JSON form of that metadata value. */
export function termsFromMetadata(value: unknown): { terms: LaunchTerms; ticker: string } {
  const v = value as { v?: unknown; ticker?: unknown; terms?: unknown };
  if (Number(v?.v) !== 1 || !Array.isArray(v.terms)) throw new Error("Not Unrugged launch metadata");
  return {
    terms: termsFromJson(hexUtf8(v.terms.join(""))),
    ticker: typeof v.ticker === "string" ? v.ticker : "",
  };
}

/**
 * Whether `policyId` is the policy these terms commit to, under this
 * project's `launch_token` script and vesting validator. A token passing this
 * check was minted under the launch policy with exactly these terms, so its
 * allocations were locked as stated at mint.
 */
export function verifyTerms(terms: LaunchTerms, policyId: string): boolean {
  return terms.vestingHash === vestingHash() && policyIdOf(terms) === policyId;
}

// ------------------------------------------------------------ Transactions

/** The payment key hash behind an address. */
export function paymentKeyHash(address: string): string {
  const { pubKeyHash } = deserializeAddress(address);
  if (!pubKeyHash) throw new Error("This address has no payment key");
  return pubKeyHash;
}

/** An enterprise address for a payment key hash. */
export function keyAddress(keyHash: string, networkId: number): string {
  return serializeAddressObj(pubKeyAddress(keyHash), networkId);
}

export type LaunchFee = {
  /** Lovelace the launch must pay. */
  launchFee: bigint;
  /** Payment key hash it goes to. */
  feeKeyHash: string;
};

export type LaunchRequest = {
  builder: TxBuilder;
  /** Who pays, signs, provides the seed UTxO, and takes the unlocked rest. */
  payer: Payer;
  /** Display ticker; also the asset name (UTF-8, at most 32 bytes). */
  ticker: string;
  supply: bigint;
  specs: AllocationSpec[];
  /** The Settings UTxO and its current value. */
  settings: { utxo: UTxO; ref: SettingsRef; fee: LaunchFee };
  /** The chain's `now` (POSIX ms). */
  now: number;
  networkId: 0 | 1;
  /** Time after full vesting before the locker may recover the rest. */
  recoveryGraceMs?: number;
  /** How long the transaction stays valid (default `LAUNCH_TTL_MS`). */
  ttlMs?: number;
};

export type LaunchResult = {
  built: BuiltTx;
  terms: LaunchTerms;
  policyId: string;
  /** policy id + asset name */
  unit: string;
};

/**
 * Build the launch transaction: spend the seed, mint the supply, pay the fee,
 * lock each allocation with the library's `lockParts`, send the unlocked rest
 * to the payer, and publish the terms. Returns it built and UNSIGNED.
 */
export async function buildLaunch(r: LaunchRequest): Promise<LaunchResult> {
  const tokenName = stringToHex(r.ticker);
  if (tokenName.length === 0 || tokenName.length > 64) {
    throw new Error("The ticker must be 1 to 32 bytes");
  }
  const { utxos, changeAddress } = await r.builder.readPayer(r.payer);
  const seed = utxos[0];
  if (seed === undefined) throw new Error("The wallet has no UTxOs to launch from");

  // Schedules start at the validity upper bound: the policy rejects any that
  // start earlier, and the builder only rounds this bound down to a slot.
  const validUntil = r.now + (r.ttlMs ?? LAUNCH_TTL_MS);
  const allocations = scheduleAllocations(
    r.specs,
    r.supply,
    validUntil,
    r.recoveryGraceMs ?? DEFAULT_RECOVERY_GRACE_MS,
  );
  const terms: LaunchTerms = {
    tokenName,
    supply: r.supply,
    seed: { txHash: seed.txHash, outputIndex: seed.outputIndex },
    locker: paymentKeyHash(changeAddress),
    allocations,
    vestingHash: vestingHash(),
    settingsPolicy: r.settings.ref.policyId,
    settingsTokenName: r.settings.ref.tokenName,
  };
  const script = launchScript(terms);
  const policyId = resolveScriptHash(script.code, script.version);
  const unit = policyId + tokenName;
  const locked = allocations.reduce((sum, a) => sum + a.amount, 0n);

  const parts: PartEntry[] = [
    spend.pubKey({ utxo: seed, label: "seed" }),
    mint.plutus({
      script,
      redeemer: { data: mConStr0([]) },
      assets: { [tokenName]: r.supply },
    }),
    referenceInput({ utxo: r.settings.utxo, label: "settings" }),
    ...allocations.flatMap((a) =>
      lockParts({
        datum: lockDatum(terms, policyId, a),
        lockAssets: [
          { unit: "lovelace", quantity: MIN_OUTPUT_LOVELACE.toString() },
          { unit, quantity: a.amount.toString() },
        ],
        minUtxoLovelace: MIN_OUTPUT_LOVELACE,
        networkId: r.networkId,
      }),
    ),
    validity({ until: validUntil }),
    metadata({ metadataLabel: LAUNCH_METADATA_LABEL, value: termsMetadata(terms, r.ticker) }),
  ];
  if (r.settings.fee.launchFee > 0n) {
    parts.push(
      output({
        address: keyAddress(r.settings.fee.feeKeyHash, r.networkId),
        value: { lovelace: r.settings.fee.launchFee },
        label: "fee",
      }),
    );
  }
  if (r.supply > locked) {
    parts.push(
      output({
        address: changeAddress,
        value: { lovelace: MIN_OUTPUT_LOVELACE, [unit]: r.supply - locked },
        label: "unlocked",
      }),
    );
  }

  const built = await r.builder.build(parts, { payer: r.payer });
  return { built, terms, policyId, unit };
}

// ------------------------------------------------------------------- Locks

type PlutusJson = {
  constructor?: number | bigint;
  fields?: PlutusJson[];
  list?: PlutusJson[];
  bytes?: string;
  int?: number | bigint;
};

function credentialFrom(j: PlutusJson | undefined): VestingDatum["beneficiary"] {
  const tag = Number(j?.constructor);
  const hash = j?.fields?.[0]?.bytes;
  if ((tag !== 0 && tag !== 1) || typeof hash !== "string") throw new Error("Bad credential");
  return { kind: tag === 0 ? "key" : "script", hash };
}

function intFrom(j: PlutusJson | undefined): number {
  if (j?.int === undefined) throw new Error("Bad integer");
  return Number(j.int);
}

/** Decode a vesting UTxO's inline datum (CBOR hex). */
export function decodeVestingDatum(cbor: string): VestingDatum {
  const j = deserializeDatum<PlutusJson>(cbor);
  const f = j.fields ?? [];
  if (Number(j.constructor) !== 0 || f.length !== 6) throw new Error("Not a vesting datum");
  return {
    beneficiary: credentialFrom(f[0]),
    locker: credentialFrom(f[1]),
    vesting: (f[2]?.list ?? []).map((a) => {
      const [policy, name, total] = a.fields ?? [];
      if (typeof policy?.bytes !== "string" || typeof name?.bytes !== "string" || total?.int === undefined) {
        throw new Error("Bad vested asset");
      }
      return { policyId: policy.bytes, assetName: name.bytes, total: BigInt(total.int) };
    }),
    startTime: intFrom(f[3]),
    endTime: intFrom(f[4]),
    recoveryTime: intFrom(f[5]),
  };
}

/** A vesting UTxO holding a launch's token, with its decoded datum. */
export type Lock = {
  utxo: UTxO;
  datum: VestingDatum;
  /** Units of the token still locked in this UTxO. */
  remaining: bigint;
};

function quantityOf(utxo: UTxO, unit: string): bigint {
  const a = utxo.output.amount.find((x) => x.unit === unit);
  return a ? BigInt(a.quantity) : 0n;
}

/**
 * Every vesting UTxO holding `unit` whose datum vests exactly that token.
 * Anyone can lock tokens at the vesting address, so callers must still match
 * these against the launch terms (`allocationStates` does).
 */
export async function fetchLocks(
  fetcher: IFetcher,
  unit: string,
  networkId: number,
): Promise<Lock[]> {
  const utxos = await fetcher.fetchAddressUTxOs(vestingScriptAddress(networkId), unit);
  const locks: Lock[] = [];
  for (const utxo of utxos) {
    if (!utxo.output.plutusData) continue;
    let datum: VestingDatum;
    try {
      datum = decodeVestingDatum(utxo.output.plutusData);
    } catch {
      continue;
    }
    const [asset] = datum.vesting;
    if (datum.vesting.length !== 1 || asset === undefined) continue;
    if (asset.policyId + asset.assetName !== unit) continue;
    locks.push({ utxo, datum, remaining: quantityOf(utxo, unit) });
  }
  return locks;
}

function sameDatum(a: VestingDatum, b: VestingDatum): boolean {
  const asset = (d: VestingDatum) =>
    d.vesting.map((v) => `${v.policyId}.${v.assetName}.${v.total}`).join(",");
  return (
    a.beneficiary.kind === b.beneficiary.kind &&
    a.beneficiary.hash === b.beneficiary.hash &&
    a.locker.kind === b.locker.kind &&
    a.locker.hash === b.locker.hash &&
    asset(a) === asset(b) &&
    a.startTime === b.startTime &&
    a.endTime === b.endTime &&
    a.recoveryTime === b.recoveryTime
  );
}

/** One allocation of a launch, with what the chain says about it now. */
export type AllocationState = ScheduledAllocation & {
  /** Units still locked at the vesting script. */
  locked: bigint;
  /** Units vested by `now` according to the schedule. */
  vested: bigint;
  /** Units that left the lock (claimed, or recovered after recovery time). */
  released: bigint;
  /** Units vested and still in the lock: what the beneficiary can claim now. */
  claimable: bigint;
  /** The UTxOs that hold this allocation. */
  locks: Lock[];
};

/**
 * Match locks against the terms. Only UTxOs carrying the exact datum an
 * allocation committed to count, so tokens someone else locks at the vesting
 * address cannot inflate a launch's locked share. Allocations with identical
 * terms share their UTxOs and are split evenly.
 */
export function allocationStates(
  terms: LaunchTerms,
  policyId: string,
  locks: Lock[],
  now: number,
): AllocationState[] {
  return terms.allocations.map((a) => {
    const expected = lockDatum(terms, policyId, a);
    const twins = terms.allocations.filter((b) =>
      sameDatum(lockDatum(terms, policyId, b), expected),
    ).length;
    const mine = locks.filter((l) => sameDatum(l.datum, expected));
    const total = mine.reduce((sum, l) => sum + l.remaining, 0n);
    const locked = total / BigInt(twins);
    const vested = vestedAt(a.amount, a.startTime, a.endTime, now);
    const released = a.amount > locked ? a.amount - locked : 0n;
    const claimable = vested > released ? vested - released : 0n;
    return { ...a, locked, vested, released, claimable, locks: mine };
  });
}

/** Build a claim of everything vested in `lock` by `now`, UNSIGNED. */
export async function buildClaim(r: {
  builder: TxBuilder;
  payer: Payer;
  lock: Lock;
  now: number;
}): Promise<BuiltTx> {
  const parts = claimParts({
    vestingUtxo: r.lock.utxo,
    datum: r.lock.datum,
    validFrom: r.now,
    minUtxoLovelace: MIN_OUTPUT_LOVELACE,
  });
  return r.builder.build(parts, { payer: r.payer });
}

/** Build the locker's recovery of `lock` after its recovery time, UNSIGNED. */
export async function buildCancel(r: {
  builder: TxBuilder;
  payer: Payer;
  lock: Lock;
  now: number;
}): Promise<BuiltTx> {
  const parts = cancelParts({ vestingUtxo: r.lock.utxo, datum: r.lock.datum, validFrom: r.now });
  return r.builder.build(parts, { payer: r.payer });
}

/**
 * The parts of a dishonest withdrawal: spend `lock` as a claim and take ALL of
 * it, with no continuing output, before the schedule allows. The vesting
 * validator must reject it. Exported so tests can submit it without the local
 * evaluator in the way.
 */
export function earlyWithdrawalParts(lock: Lock, now: number): PartEntry[] {
  return [
    spend.plutus({
      utxo: lock.utxo,
      script: vestingScript(),
      redeemer: { data: claimRedeemer() },
    }),
    ...authorizationParts(lock.datum.beneficiary, undefined),
    validity({ from: now }),
  ];
}

export type EarlyWithdrawalOutcome =
  | { rejected: true; reason: string }
  | { rejected: false; built: BuiltTx };

/**
 * Try to withdraw the whole lock before its end time. Building runs the
 * vesting validator, which rejects it; the outcome carries its reason. Should
 * it ever build, the caller gets the transaction to show that it did.
 */
export async function attemptEarlyWithdrawal(r: {
  builder: TxBuilder;
  payer: Payer;
  lock: Lock;
  now: number;
}): Promise<EarlyWithdrawalOutcome> {
  if (r.now >= r.lock.datum.endTime) {
    throw new Error("This lock has fully vested: withdrawing everything is an honest claim now");
  }
  try {
    const built = await r.builder.build(earlyWithdrawalParts(r.lock, r.now), { payer: r.payer });
    return { rejected: false, built };
  } catch (e) {
    return { rejected: true, reason: e instanceof Error ? e.message : String(e) };
  }
}

/** Redeemer of a `Burn`, for completeness: the policy only allows burning. */
export const burnRedeemer = (): Data => mConStr1([]);
