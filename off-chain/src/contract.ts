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
  withdrawal,
} from "@meshsdk/core";
import {
  authorizationParts,
  cancelParts,
  claimParts,
  claimRedeemer,
  lockParts,
  registerWithdrawalScript,
  type VestingDatum,
  vestingDatumToData,
  vestingScript,
  vestingScriptAddress,
} from "@contracts-library/meshjs";

import { bundledBlueprint } from "./blueprint.generated.js";
import { LEGACY_V1_LAUNCH_COMPILED_CODE } from "./legacy-launch-v1.js";
import {
  type AllocationSpec,
  DEFAULT_RECOVERY_GRACE_MS,
  type ScheduledAllocation,
  scheduleAllocations,
  vestedAt,
} from "./schedule.js";

// Core, framework-agnostic bindings for Tranchflow. No Node-only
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

/** The compiled `tranche_redeem` script, unparameterised. */
export function redeemCompiledCode(): string {
  if (bundledBlueprint === null) {
    throw new Error(
      "No blueprint was bundled into this build. Build the on-chain component first.",
    );
  }
  return findValidator(bundledBlueprint, "tranche_redeem.withdraw");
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
  /**
   * Hash of the tranche redeem script. Absent on launches made before tranche
   * tokens existed ("v1"), which verify against the policy as first deployed.
   */
  redeemHash?: string;
  settingsPolicy: string;
  settingsTokenName: string;
};

/** Hash of the contracts-library linear vesting validator. */
export function vestingHash(): string {
  const script = vestingScript();
  return resolveScriptHash(script.code, script.version);
}

const keyCredential = (hash: string): Data => mConStr0([hash]);
/** Aiken's Bool: False is constructor 0, True constructor 1. */
const bool = (b: boolean): Data => (b ? mConStr1([]) : mConStr0([]));

/** Whether these terms predate tranche tokens (no redeem script named). */
export function isLegacyTerms(t: LaunchTerms): boolean {
  return t.redeemHash === undefined;
}

/** `LaunchConfig` as Plutus data, field for field as in launch.ak. */
export function termsToData(t: LaunchTerms): Data {
  if (isLegacyTerms(t)) {
    // The v1 shape: no team/tradable flags, no redeem hash.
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
  return mConStr0([
    t.tokenName,
    t.supply,
    mConStr0([t.seed.txHash, t.seed.outputIndex]),
    keyCredential(t.locker),
    t.allocations.map((a) =>
      mConStr0([
        keyCredential(a.beneficiary),
        a.amount,
        a.startTime,
        a.endTime,
        a.recoveryTime,
        bool(a.team),
        bool(a.tradable),
      ]),
    ),
    t.vestingHash,
    t.redeemHash as string,
    t.settingsPolicy,
    t.settingsTokenName,
  ]);
}

/** The parameterised `launch_token` script (v1 code for v1 terms). */
export function launchScript(terms: LaunchTerms) {
  const compiled = isLegacyTerms(terms) ? LEGACY_V1_LAUNCH_COMPILED_CODE : launchCompiledCode();
  return {
    code: applyParamsToScript(compiled, [termsToData(terms)], "Mesh"),
    version: LANGUAGE_VERSION,
  };
}

// ---------------------------------------------------------- Tranche tokens

/**
 * The tranche redeem script, parameterised by the vesting validator's hash.
 * Every tradable allocation's lock names it as beneficiary and locker.
 */
export function redeemScript() {
  return {
    code: applyParamsToScript(redeemCompiledCode(), [vestingHash()], "Mesh"),
    version: LANGUAGE_VERSION,
  };
}

/** Hash of the tranche redeem script. */
export function redeemHash(): string {
  const script = redeemScript();
  return resolveScriptHash(script.code, script.version);
}

/** Milliseconds in a day. */
const DAY = 86_400_000;

/** YYYYMMDD of a POSIX ms time, in UTC (mirrors `tranches.date_digits`). */
export function utcDateDigits(ms: number): string {
  const d = new Date(Math.floor(ms / DAY) * DAY);
  const pad = (n: number, w: number) => n.toString().padStart(w, "0");
  return pad(d.getUTCFullYear(), 4) + pad(d.getUTCMonth() + 1, 2) + pad(d.getUTCDate(), 2);
}

/**
 * The tranche token's asset name (hex) for a token (asset name hex) unlocking
 * at `endTime`: the token name, "." and YYYYMMDD (mirrors `tranche_name`).
 */
export function trancheName(tokenNameHex: string, endTime: number): string {
  return tokenNameHex + stringToHex(`.${utcDateDigits(endTime)}`);
}

/** Whether a schedule is a tranche lock's: a date lock opening at 00:00 UTC. */
export function isTrancheSchedule(startTime: number, endTime: number): boolean {
  return endTime > 0 && endTime % DAY === 0 && startTime + 1 === endTime;
}

/**
 * The parts that register the redeem script's stake credential, once per
 * network, so that zero withdrawals from it are valid. Pays the ledger's stake
 * deposit (2 ada on mainnet and the public testnets), refundable only by
 * unregistering, which the script never allows.
 */
export function registerRedeemParts(): PartEntry[] {
  return [registerWithdrawalScript(redeemScript())];
}

/** The policy id the terms commit to. */
export function policyIdOf(terms: LaunchTerms): string {
  const script = launchScript(terms);
  return resolveScriptHash(script.code, script.version);
}

/**
 * The vesting datum an allocation is locked with. A tradable allocation's lock
 * names the redeem script as beneficiary and locker; every other lock names
 * the beneficiary's key and the creator's key.
 */
export function lockDatum(
  terms: LaunchTerms,
  policyId: string,
  allocation: ScheduledAllocation,
): VestingDatum {
  if (allocation.tradable && !isLegacyTerms(terms)) {
    const redeem = { kind: "script" as const, hash: terms.redeemHash as string };
    return {
      beneficiary: redeem,
      locker: redeem,
      vesting: [{ policyId, assetName: terms.tokenName, total: allocation.amount }],
      startTime: allocation.startTime,
      endTime: allocation.endTime,
      recoveryTime: allocation.recoveryTime,
    };
  }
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
  const terms: LaunchTerms = {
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
      team: a.team === true,
      tradable: a.tradable === true,
    })),
    vestingHash: hex(j.vestingHash, "vestingHash"),
    settingsPolicy: hex(j.settingsPolicy, "settingsPolicy"),
    settingsTokenName: hex(j.settingsTokenName, "settingsTokenName"),
  };
  if (j.redeemHash !== undefined) terms.redeemHash = hex(j.redeemHash, "redeemHash");
  return terms;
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
  if (Number(v?.v) !== 1 || !Array.isArray(v.terms)) throw new Error("Not Tranchflow launch metadata");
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
  if (terms.vestingHash !== vestingHash()) return false;
  if (!isLegacyTerms(terms) && terms.redeemHash !== redeemHash()) return false;
  return policyIdOf(terms) === policyId;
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
  const tradable = allocations.filter((a) => a.tradable);
  if (tradable.length > 0 && tokenName.length / 2 + 9 > 32) {
    throw new Error("With tradable allocations the ticker must be at most 23 bytes");
  }
  const terms: LaunchTerms = {
    tokenName,
    supply: r.supply,
    seed: { txHash: seed.txHash, outputIndex: seed.outputIndex },
    locker: paymentKeyHash(changeAddress),
    allocations,
    vestingHash: vestingHash(),
    redeemHash: redeemHash(),
    settingsPolicy: r.settings.ref.policyId,
    settingsTokenName: r.settings.ref.tokenName,
  };
  const script = launchScript(terms);
  const policyId = resolveScriptHash(script.code, script.version);
  const unit = policyId + tokenName;
  const locked = allocations.reduce((sum, a) => sum + a.amount, 0n);

  // The supply, plus each tradable allocation's tranche tokens (allocations
  // unlocking the same day share one tranche token).
  const minted: Record<string, bigint> = { [tokenName]: r.supply };
  for (const a of tradable) {
    const name = trancheName(tokenName, a.endTime);
    minted[name] = (minted[name] ?? 0n) + a.amount;
  }

  const parts: PartEntry[] = [
    spend.pubKey({ utxo: seed, label: "seed" }),
    mint.plutus({
      script,
      redeemer: { data: mConStr0([]) },
      assets: minted,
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
    // Each tradable allocation's tranche tokens go to its beneficiary, in an
    // output of their own.
    ...tradable.map((a) =>
      output({
        address: keyAddress(a.beneficiary, r.networkId),
        value: { lovelace: MIN_OUTPUT_LOVELACE, [policyId + trancheName(tokenName, a.endTime)]: a.amount },
        label: "tranche",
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

// ------------------------------------------------------------ Redemption

/** A tranche lock and the tranche token it is redeemed with. */
export type TrancheLock = Lock & {
  /** Unit (policy id + asset name) of its tranche token. */
  trancheUnit: string;
};

/**
 * The tranche locks among `locks`: those whose datum names the redeem script
 * and has a tranche schedule. Tranche tokens of one day redeem against any
 * lock of that day, so locks are grouped by `trancheUnit`.
 */
export function trancheLocks(locks: Lock[], redeem = redeemHash()): TrancheLock[] {
  return locks.flatMap((l) => {
    const [asset] = l.datum.vesting;
    if (asset === undefined || l.datum.vesting.length !== 1) return [];
    if (l.datum.beneficiary.kind !== "script" || l.datum.beneficiary.hash !== redeem) return [];
    if (!isTrancheSchedule(l.datum.startTime, l.datum.endTime)) return [];
    return [{ ...l, trancheUnit: asset.policyId + trancheName(asset.assetName, l.datum.endTime) }];
  });
}

/**
 * Pick tranche locks of one day to release `amount` real tokens: whole locks
 * first, largest first; the last one partly, with the rest put back under the
 * same datum. Throws if the locks hold less than `amount`.
 */
export function planRedemption(
  locks: TrancheLock[],
  amount: bigint,
): { lock: TrancheLock; take: bigint; putBack: bigint }[] {
  if (amount <= 0n) throw new Error("Redeem a positive amount");
  const units = new Set(locks.map((l) => l.trancheUnit));
  if (units.size > 1) throw new Error("Redeem one tranche token at a time");
  const sorted = [...locks].sort((a, b) => (a.remaining === b.remaining ? 0 : a.remaining > b.remaining ? -1 : 1));
  const plan: { lock: TrancheLock; take: bigint; putBack: bigint }[] = [];
  let left = amount;
  for (const lock of sorted) {
    if (left === 0n) break;
    if (lock.remaining === 0n) continue;
    const take = lock.remaining <= left ? lock.remaining : left;
    plan.push({ lock, take, putBack: lock.remaining - take });
    left -= take;
  }
  if (left > 0n) throw new Error(`The locks of this tranche hold ${amount - left}, less than ${amount}`);
  return plan;
}

/**
 * Build a redemption, UNSIGNED: burn `amount` tranche tokens and take the same
 * number of real tokens out of tranche locks of that day. Only valid from the
 * unlock day on (before it the vesting contract releases nothing). The burn
 * runs the launch policy's `Burn`; the zero withdrawal runs the redeem script,
 * which checks the burn matches what left the locks. The payer must hold the
 * tranche tokens; the real tokens go to its change.
 */
export async function buildRedeem(r: {
  builder: TxBuilder;
  payer: Payer;
  terms: LaunchTerms;
  locks: TrancheLock[];
  amount: bigint;
  now: number;
  networkId: number;
}): Promise<BuiltTx> {
  if (isLegacyTerms(r.terms)) throw new Error("This launch has no tranche tokens");
  const plan = planRedemption(r.locks, r.amount);
  const first = plan[0]!.lock;
  if (r.now < first.datum.endTime) {
    throw new Error(`This tranche unlocks on ${new Date(first.datum.endTime).toISOString().slice(0, 10)}`);
  }
  const policyId = first.trancheUnit.slice(0, 56);
  const name = first.trancheUnit.slice(56);
  const redeem = redeemScript();
  const parts: PartEntry[] = [
    ...plan.map(({ lock }) =>
      spend.plutus({
        utxo: lock.utxo,
        script: vestingScript(),
        redeemer: { data: claimRedeemer() },
      }),
    ),
    ...plan
      .filter((p) => p.putBack > 0n)
      .map(({ lock, putBack }) =>
        output({
          address: lock.utxo.output.address,
          value: { lovelace: MIN_OUTPUT_LOVELACE, [lock.datum.vesting[0]!.policyId + lock.datum.vesting[0]!.assetName]: putBack },
          datum: { type: "inline", data: vestingDatumToData(lock.datum) },
          label: "put back",
        }),
      ),
    mint.plutus({
      script: launchScript(r.terms),
      redeemer: { data: burnRedeemer() },
      assets: { [name]: -r.amount },
    }),
    withdrawal.plutus({
      script: redeem,
      redeemer: { data: mConStr0([]) },
      amount: 0n,
    }),
    validity({ from: r.now }),
  ];
  if (policyId !== policyIdOf(r.terms)) throw new Error("These locks are not this launch's");
  return r.builder.build(parts, { payer: r.payer });
}
