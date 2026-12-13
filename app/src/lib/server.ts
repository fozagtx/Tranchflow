// Server-only chain access for the route handlers and server components.
// The provider key never leaves the server: pages call these functions or the
// /api routes, and the browser only ever talks to its wallet.

import {
  allocationStates,
  BlockfrostProvider,
  type ChainProvider,
  customNetwork,
  DEFAULT_BADGE,
  decodeSettings,
  decodeVestingDatum,
  earnsBadge,
  findSettingsUtxo,
  LAUNCH_METADATA_LABEL,
  type LaunchFee,
  type LaunchTerms,
  policyIdOf,
  type SettingsDeployment,
  type SettingsRef,
  settingsRefFor,
  termsFromMetadata,
  TxBuilder,
  vestedAt,
  verifyTerms,
  vestingScriptAddress,
  fetchLocks,
  YaciProvider,
  LOCK_METADATA_LABEL,
  lockRecordFrom,
  type LockRecord,
  KoiosChainProvider,
  trancheLocks,
  trancheName,
  type TrancheLock,
} from "unrugged-launch-off-chain";

import deployments from "@/config/deployments.json";
import superseded from "@/config/superseded.json";
import type { Holding, LaunchListItem, LaunchView, LockRow, Position, TrancheView, TrustResult } from "./types";

type Provider = ChainProvider & { get(path: string): Promise<any> };

export type Chain = {
  provider: Provider;
  network: Parameters<typeof customNetwork>[0] extends never ? never : any;
  networkId: 0 | 1;
  name: string;
};

let cached: Promise<Chain> | null = null;

/**
 * The chain this server reads: a local devnet when INDEXER_URL is set (the
 * Playwright smoke test), otherwise Blockfrost for CARDANO_NETWORK (preprod).
 */
export function chain(): Promise<Chain> {
  cached ??= (async () => {
    const indexer = (process.env.INDEXER_URL ?? "").trim();
    if (indexer) {
      const provider = new YaciProvider(indexer) as unknown as Provider;
      const block = await provider.get("blocks/latest");
      const network = customNetwork({
        name: "devnet",
        systemStart: Number(block.time) * 1000 - Number(block.slot) * 1000,
        slotLengthMs: 1000,
        epochLength: 432000,
      });
      return { provider, network, networkId: 0, name: "devnet" };
    }
    const projectId = (process.env.BLOCKFROST_PROJECT_ID ?? "").trim();
    const name = (process.env.CARDANO_NETWORK ?? "preprod") as "preprod" | "preview" | "mainnet";
    // Blockfrost when a key is set; otherwise Koios, the free public API.
    const provider = (projectId ? new BlockfrostProvider(projectId) : new KoiosChainProvider(name, (process.env.KOIOS_API_KEY ?? "").trim() || undefined)) as unknown as Provider;
    return { provider, network: name, networkId: name === "mainnet" ? 1 : 0, name };
  })();
  cached.catch(() => {
    cached = null;
  });
  return cached;
}

export async function builder(): Promise<TxBuilder> {
  const c = await chain();
  return new TxBuilder({ network: c.network, provider: c.provider });
}

/** The chain's `now`: the latest block's time, in POSIX ms. */
export async function chainNow(): Promise<number> {
  const block = await (await chain()).provider.get("blocks/latest");
  return Number(block.time) * 1000;
}

/** This network's Settings deployment, from SETTINGS_DEPLOYMENT or the config file. */
export async function deployment(): Promise<SettingsDeployment> {
  const fromEnv = (process.env.SETTINGS_DEPLOYMENT ?? "").trim();
  if (fromEnv) return JSON.parse(fromEnv) as SettingsDeployment;
  const name = (await chain()).name;
  const d = (deployments as Record<string, SettingsDeployment>)[name];
  if (!d) throw new Error(`No Settings deployment for ${name}. Run \`just deploy\`.`);
  return d;
}

export async function settings(): Promise<{
  ref: SettingsRef;
  fee: LaunchFee;
  utxo: Awaited<ReturnType<typeof findSettingsUtxo>>;
}> {
  const c = await chain();
  const ref = settingsRefFor(await deployment(), c.networkId);
  const utxo = await findSettingsUtxo(c.provider, ref);
  if (!utxo?.output.plutusData) throw new Error("The Settings UTxO is not on chain");
  return { ref, fee: decodeSettings(utxo.output.plutusData).state.fee, utxo };
}

export function badgeThresholds() {
  return {
    minLockedBps: Number(process.env.BADGE_MIN_LOCKED_BPS ?? DEFAULT_BADGE.minLockedBps),
    minDurationDays: Number(process.env.BADGE_MIN_DURATION_DAYS ?? DEFAULT_BADGE.minDurationDays),
  };
}

// ---------- Shared reads ----------
// One page can need the same record dozens of times (every token reads the
// whole vesting address). Reads for display are shared for a few seconds and
// limited in parallel, so the public indexers do not rate limit us. Code that
// builds transactions must not use these: it reads the provider directly.

const shared = new Map<string, { at: number; value: Promise<any> }>();

function share<T>(key: string, ttlMs: number, read: () => Promise<T>): Promise<T> {
  const hit = shared.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  if (shared.size > 2000) shared.clear();
  const entry = { at: Date.now(), value: read() };
  shared.set(key, entry);
  // Failures (including "not found yet") are never remembered.
  entry.value.catch(() => {
    if (shared.get(key) === entry) shared.delete(key);
  });
  return entry.value;
}

const MAX_PARALLEL = 5;
let running = 0;
const queue: (() => void)[] = [];

async function limited<T>(read: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((go) => queue.push(go));
  else running++;
  try {
    return await read();
  } finally {
    // Hand the slot to the next reader, or free it.
    const next = queue.shift();
    if (next) next();
    else running--;
  }
}

/** Every UTxO at the vesting script, at most 15 seconds old. For display only. */
async function vestingUtxos() {
  const c = await chain();
  return share("vesting", 15_000, () => c.provider.fetchAddressUTxOs(vestingScriptAddress(c.networkId)));
}

/** Chain time, at most 10 seconds old. For display only. */
const displayNow = () => share("now", 10_000, chainNow);

const BACKOFF_MS = [1_000, 2_500, 5_000];

/** An indexer record, or null when it is missing or cannot be read. */
async function tryGet(path: string): Promise<any | null> {
  const read = async (attempt = 0): Promise<any> => {
    try {
      return await (await chain()).provider.get(path);
    } catch (e) {
      const wait = BACKOFF_MS[attempt];
      // Retry only when the indexer is busy; a missing record is an answer.
      if (wait === undefined || !/HTTP (429|5\d\d)/.test(String(e))) throw e;
      await new Promise((r) => setTimeout(r, wait));
      return read(attempt + 1);
    }
  };
  // A confirmed transaction never changes; balances and supplies do.
  const ttl = path.startsWith("txs/") ? 600_000 : 30_000;
  try {
    return await share(path, ttl, () => limited(() => read()));
  } catch {
    return null;
  }
}

const hexToText = (hex: string) => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(
      Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16)),
    );
  } catch {
    return hex;
  }
};

/** The launch terms published in a transaction's metadata, or null. */
async function termsOfTx(
  txHash: string,
): Promise<{ terms: LaunchTerms; ticker: string; blockTime: number | null } | null> {
  const rows: { label: string; json_metadata: unknown; block_time?: number }[] | null = await tryGet(
    `txs/${txHash}/metadata`,
  );
  const row = rows?.find((r) => String(r.label) === String(LAUNCH_METADATA_LABEL));
  if (!row) return null;
  try {
    return {
      ...termsFromMetadata(row.json_metadata),
      blockTime: row.block_time ? Number(row.block_time) * 1000 : null,
    };
  } catch {
    return null;
  }
}

/**
 * Everything the trust page shows, read from the chain. The token counts as
 * ours only if the terms in its minting transaction hash to its policy id
 * under this project's launch script.
 */
export async function readLaunch(policyId: string, hintTx?: string): Promise<TrustResult> {
  if (!/^[0-9a-f]{56}$/.test(policyId)) {
    return { status: "not-ours", policyId, reason: "That is not a policy id." };
  }
  const c = await chain();
  const assets: { asset: string; quantity: string }[] | null = await tryGet(
    `assets/policy/${policyId}`,
  );
  // A launch mints its token and, for tradable allocations, one tranche token
  // per unlock day, all in the launch transaction. Which name is the token is
  // settled against the terms below.
  const first = assets?.[0] ? await tryGet(`assets/${assets[0].asset}`) : null;
  // Indexers without asset endpoints (a local Yaci devnet) need the launch
  // transaction as a hint. That is safe: the terms must still hash to the
  // policy id below, so a wrong hint cannot fake a lock.
  const launchTx: string | undefined =
    first?.initial_mint_tx_hash ?? (hintTx && /^[0-9a-f]{64}$/.test(hintTx) ? hintTx : undefined);
  if (!launchTx) return { status: "not-found", policyId };
  const published = await termsOfTx(launchTx);
  if (!published) {
    return {
      status: "not-ours",
      policyId,
      reason: "Its minting transaction carries no Tranchflow launch terms.",
    };
  }
  const { terms, ticker } = published;
  const unit = policyId + terms.tokenName;
  const trancheUnits = new Set(
    terms.allocations.filter((a) => a.tradable).map((a) => policyId + trancheName(terms.tokenName, a.endTime)),
  );
  if (assets?.some((a) => a.asset !== unit && !trancheUnits.has(a.asset))) {
    return { status: "not-ours", policyId, reason: "The minted asset names do not match the launch terms." };
  }
  const info = assets ? await tryGet(`assets/${unit}`) : null;
  if (!verifyTerms(terms, policyId)) {
    return {
      status: "not-ours",
      policyId,
      reason:
        "The terms in its minting transaction do not hash to this policy id, so the lock was not enforced by the Tranchflow launch policy.",
    };
  }

  const now = await displayNow();
  const tx = await tryGet(`txs/${launchTx}`);
  const launchedAt = tx?.block_time ? Number(tx.block_time) * 1000 : published.blockTime;
  const locks = await fetchLocks(
    {
      fetchAddressUTxOs: async (_address: string, asset?: string) =>
        (await vestingUtxos()).filter((u) => u.output.amount.some((a) => a.unit === asset)),
    } as unknown as ChainProvider,
    unit,
    c.networkId,
  );
  const states = allocationStates(terms, policyId, locks, now);
  const sum = (f: (s: (typeof states)[number]) => bigint) => states.reduce((t, s) => t + f(s), 0n);
  const committed = sum((s) => s.amount);
  const locked = sum((s) => s.locked);
  const released = sum((s) => s.released);
  const badge = earnsBadge(terms.allocations, terms.supply, launchedAt ?? now, badgeThresholds());

  const view: LaunchView = {
    status: "verified",
    policyId,
    unit,
    ticker: ticker || hexToText(terms.tokenName),
    tokenName: terms.tokenName,
    supply: terms.supply.toString(),
    outstanding: String(info?.quantity ?? terms.supply),
    launchTx,
    launchedAt,
    locker: terms.locker,
    vestingAddress: vestingScriptAddress(c.networkId),
    settingsPolicy: terms.settingsPolicy,
    allocations: states.map((s, index) => ({
      index,
      label: s.label,
      beneficiary: s.beneficiary,
      amount: s.amount.toString(),
      startTime: s.startTime,
      endTime: s.endTime,
      recoveryTime: s.recoveryTime,
      locked: s.locked.toString(),
      vested: s.vested.toString(),
      released: s.released.toString(),
      claimable: s.claimable.toString(),
      locks: s.locks.map((l) => ({
        txHash: l.utxo.input.txHash,
        outputIndex: l.utxo.input.outputIndex,
        remaining: l.remaining.toString(),
      })),
      team: s.team,
      tradable: s.tradable,
      trancheUnit: s.tradable ? policyId + trancheName(terms.tokenName, s.endTime) : undefined,
    })),
    tranches: tranchesOf(trancheLocks(states.filter((s) => s.tradable).flatMap((s) => s.locks))),
    totals: {
      committed: committed.toString(),
      locked: locked.toString(),
      released: released.toString(),
      unlocked: (terms.supply - committed).toString(),
    },
    badge,
    now,
  };
  return view;
}

/** Tranche locks grouped by tranche token, earliest unlock first. */
function tranchesOf(locks: TrancheLock[]): TrancheView[] {
  const byUnit = new Map<string, TrancheView>();
  for (const l of locks) {
    const t = byUnit.get(l.trancheUnit) ?? {
      unit: l.trancheUnit,
      name: hexToText(l.trancheUnit.slice(56)),
      unlocksAt: l.datum.endTime,
      locked: "0",
    };
    t.locked = (BigInt(t.locked) + l.remaining).toString();
    byUnit.set(l.trancheUnit, t);
  }
  return [...byUnit.values()].sort((a, b) => a.unlocksAt - b.unlocksAt);
}

/**
 * What a redemption of `trancheUnit` needs: the launch terms (verified against
 * the policy id) and the tranche locks of that day. Locks are matched to the
 * terms' own datums, so a stray lock at the vesting address is never used.
 */
export async function trancheRedemption(trancheUnit: string) {
  const policyId = trancheUnit.slice(0, 56);
  const view = await readLaunch(policyId);
  if (view.status !== "verified") throw new Error("That token is not a verified Tranchflow launch");
  const published = await termsOfTx(view.launchTx);
  if (!published) throw new Error("Launch terms not found");
  const c = await chain();
  const states = allocationStates(
    published.terms,
    policyId,
    await fetchLocks(c.provider, view.unit, c.networkId),
    await chainNow(),
  );
  const locks = trancheLocks(states.filter((s) => s.tradable).flatMap((s) => s.locks)).filter(
    (l) => l.trancheUnit === trancheUnit,
  );
  if (locks.length === 0) throw new Error("Nothing is locked behind that tranche token");
  return { terms: published.terms, locks, networkId: c.networkId };
}

/**
 * Recent launches, from the metadata label every launch publishes under. A
 * row is listed only if its terms hash to a policy that really minted in that
 * transaction, so forged metadata does not show up.
 */
export async function listLaunches(limit = 20): Promise<LaunchListItem[]> {
  const rows: { tx_hash: string; json_metadata: unknown }[] | null = await tryGet(
    `metadata/txs/labels/${LAUNCH_METADATA_LABEL}?order=desc&count=${limit}`,
  );
  if (!rows) return [];
  const items = await Promise.all(
    rows.map(async (row): Promise<LaunchListItem | null> => {
      try {
        const { terms, ticker } = termsFromMetadata(row.json_metadata);
        const policyId = policyIdOf(terms);
        const info = await tryGet(`assets/${policyId}${terms.tokenName}`);
        if (info?.initial_mint_tx_hash !== row.tx_hash) return null;
        const committed = terms.allocations.reduce((s, a) => s + a.amount, 0n);
        return {
          policyId,
          ticker: ticker || hexToText(terms.tokenName),
          supply: terms.supply.toString(),
          lockedBps: Number((committed * 10000n) / terms.supply),
          launchTx: row.tx_hash,
        };
      } catch {
        return null;
      }
    }),
  );
  return items.filter((i): i is LaunchListItem => i !== null);
}

/**
 * Every launch, newest first, each one verified the same way as its trust page.
 * Candidates come from the launch metadata label when the indexer can list it
 * (Blockfrost); otherwise from the locks sitting at the vesting script, whose
 * transaction is the launch for any lock not yet claimed from. A candidate is
 * listed only if its published terms hash to its policy id.
 */
export async function catalog(limit = 40): Promise<LaunchView[]> {
  const hints = new Map<string, Set<string>>();
  const add = (policyId: string, txHash: string) => {
    if (!hints.has(policyId)) hints.set(policyId, new Set());
    hints.get(policyId)!.add(txHash);
  };
  const rows: { tx_hash: string; json_metadata: unknown }[] | null = await tryGet(
    `metadata/txs/labels/${LAUNCH_METADATA_LABEL}?order=desc&count=${limit}`,
  );
  if (rows) {
    for (const row of rows) {
      try {
        add(policyIdOf(termsFromMetadata(row.json_metadata).terms), row.tx_hash);
      } catch {
        // not a launch
      }
    }
  } else {
      const utxos = await vestingUtxos();
    for (const utxo of utxos) {
      if (!utxo.output.plutusData) continue;
      try {
        const [asset] = decodeVestingDatum(utxo.output.plutusData).vesting;
        if (asset?.policyId) add(asset.policyId, utxo.input.txHash);
      } catch {
        // not a vesting datum
      }
    }
  }
  const views = await Promise.all(
    [...hints].slice(0, limit).map(async ([policyId, txs]) => {
      for (const tx of txs) {
        const result = await readLaunch(policyId, tx).catch(() => null);
        if (result?.status === "verified") return result;
      }
      return null;
    }),
  );
  return views
    .filter((v): v is LaunchView => v !== null && !superseded.includes(v.policyId))
    .sort((x, y) => (y.launchedAt ?? 0) - (x.launchedAt ?? 0));
}

/** Every vesting position whose beneficiary is `keyHash`, across launches. */
export async function positionsOf(keyHash: string): Promise<Position[]> {
  const now = await displayNow();
  const utxos = await vestingUtxos();
  const verified = new Map<string, Promise<TrustResult>>();
  const out: Position[] = [];
  for (const utxo of utxos) {
    if (!utxo.output.plutusData) continue;
    let datum;
    try {
      datum = decodeVestingDatum(utxo.output.plutusData);
    } catch {
      continue;
    }
    if (datum.beneficiary.kind !== "key" || datum.beneficiary.hash !== keyHash) continue;
    const [asset] = datum.vesting;
    if (!asset || datum.vesting.length !== 1 || asset.policyId === "") continue;
    const unit = asset.policyId + asset.assetName;
    if (!verified.has(asset.policyId)) verified.set(asset.policyId, readLaunch(asset.policyId));
    const launch = await verified.get(asset.policyId)!;
    const remaining = BigInt(utxo.output.amount.find((a) => a.unit === unit)?.quantity ?? "0");
    const vested = vestedAt(asset.total, datum.startTime, datum.endTime, now);
    const released = asset.total - remaining;
    out.push({
      policyId: asset.policyId,
      ticker: launch.status === "verified" ? launch.ticker : hexToText(asset.assetName),
      unit,
      verified: launch.status === "verified",
      txHash: utxo.input.txHash,
      outputIndex: utxo.input.outputIndex,
      remaining: remaining.toString(),
      total: asset.total.toString(),
      startTime: datum.startTime,
      endTime: datum.endTime,
      recoveryTime: datum.recoveryTime,
      vested: vested.toString(),
      claimable: (vested > released ? vested - released : 0n).toString(),
    });
  }
  return out;
}

/** The lock UTxO at `txHash#outputIndex`, decoded. */
export async function lockAt(txHash: string, outputIndex: number) {
  const c = await chain();
  const utxos = await c.provider.fetchUTxOs(txHash, outputIndex);
  const utxo = utxos.find((u) => u.input.outputIndex === outputIndex);
  if (!utxo?.output.plutusData) throw new Error("That lock is not on chain (already claimed?)");
  if (utxo.output.address !== vestingScriptAddress(c.networkId)) {
    throw new Error("That output is not at the vesting script");
  }
  const datum = decodeVestingDatum(utxo.output.plutusData);
  const [asset] = datum.vesting;
  const unit = asset ? asset.policyId + asset.assetName : "";
  const remaining = BigInt(utxo.output.amount.find((a) => a.unit === unit)?.quantity ?? "0");
  return { utxo, datum, remaining };
}

// ------------------------------------------------------------ Token ops

const hexText = (h: string) => {
  try {
    const t = Buffer.from(h, "hex").toString("utf8");
    return /^[\x20-\x7e]+$/.test(t) ? t : h.slice(0, 12);
  } catch {
    return h.slice(0, 12);
  }
};

/** Native tokens the wallet holds, summed over its UTxOs. */
export async function holdingsOf(payer: { changeAddress: string; utxos: string[] }): Promise<Holding[]> {
  const { utxos } = await (await builder()).readPayer(payer);
  const sums = new Map<string, bigint>();
  for (const u of utxos) {
    for (const [unit, quantity] of Object.entries(u.value)) {
      if (unit === "lovelace" || unit === "") continue;
      sums.set(unit, (sums.get(unit) ?? 0n) + BigInt(quantity as bigint | string | number));
    }
  }
  return [...sums]
    .map(([unit, quantity]) => ({
      unit,
      policyId: unit.slice(0, 56),
      name: hexText(unit.slice(56)) || short56(unit),
      quantity: quantity.toString(),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
const short56 = (u: string) => `${u.slice(0, 6)}…${u.slice(50, 56)}`;

const recordCache = new Map<string, Promise<LockRecord | null>>();
/** The lock record a transaction published (metadata 7415), if any. */
function lockRecordOf(txHash: string): Promise<LockRecord | null> {
  if (!recordCache.has(txHash)) {
    recordCache.set(
      txHash,
      tryGet(`txs/${txHash}/metadata`).then((rows: { label: string; json_metadata: unknown }[] | null) => {
        const row = rows?.find((r) => String(r.label) === String(LOCK_METADATA_LABEL));
        return row ? lockRecordFrom(row.json_metadata) : null;
      }),
    );
  }
  return recordCache.get(txHash)!;
}

/**
 * Every lock at the vesting contract that holds a token of `policyId`, from
 * any locker: launch allocations, token locks, vesting, airdrops. Each is
 * enforced by the contract whatever its label says; labels come from the
 * lock transaction's own metadata.
 */
export async function locksOfPolicy(policyId: string, launchTx?: string): Promise<LockRow[]> {
  const now = await displayNow();
  const utxos = await vestingUtxos();
  const rows: LockRow[] = [];
  for (const utxo of utxos) {
    if (!utxo.output.plutusData) continue;
    let datum;
    try {
      datum = decodeVestingDatum(utxo.output.plutusData);
    } catch {
      continue;
    }
    const asset = datum.vesting.find((a) => a.policyId === policyId);
    if (!asset || datum.beneficiary.kind !== "key") continue;
    const unit = asset.policyId + asset.assetName;
    const remaining = BigInt(utxo.output.amount.find((a) => a.unit === unit)?.quantity ?? "0");
    const vested = vestedAt(asset.total, datum.startTime, datum.endTime, now);
    const released = asset.total - remaining;
    const record = await lockRecordOf(utxo.input.txHash);
    rows.push({
      txHash: utxo.input.txHash,
      outputIndex: utxo.input.outputIndex,
      unit,
      ticker: hexText(asset.assetName),
      kind: utxo.input.txHash === launchTx ? "launch" : (record?.kind ?? "lock"),
      name: utxo.input.txHash === launchTx ? "Launch allocation" : record?.name || "",
      beneficiary: datum.beneficiary.hash,
      locker: datum.locker.hash,
      total: asset.total.toString(),
      remaining: remaining.toString(),
      startTime: datum.startTime,
      endTime: datum.endTime,
      recoveryTime: datum.recoveryTime,
      vested: vested.toString(),
      claimable: (vested > released ? vested - released : 0n).toString(),
    });
  }
  return rows.sort((a, b) => a.endTime - b.endTime);
}

/** Circulating supply of a unit, where the indexer knows it. */
export async function supplyOf(unit: string): Promise<bigint | null> {
  const info = await tryGet(`assets/${unit}`);
  return info?.quantity ? BigInt(info.quantity) : null;
}

/** Whether a transaction is on chain yet. */
export async function txConfirmed(txHash: string): Promise<boolean> {
  return (await tryGet(`txs/${txHash}`)) !== null;
}

/**
 * Locks of tokens minted with Tranchflow. The vesting script is shared by every
 * ContractsLibrary user, so other tokens there are not ours to list.
 */
export async function launchedTokens() {
  const [launches, locked] = await Promise.all([catalog(), lockedTokens()]);
  return launches.flatMap((l) => {
    const t = locked.find((x) => x.policyId === l.policyId);
    return t ? [{ ...t, hint: process.env.INDEXER_URL ? l.launchTx : undefined }] : [];
  });
}

/** Tokens with Tranchflow locks, grouped by policy, newest activity first. */
export async function lockedTokens(): Promise<
  { policyId: string; ticker: string; locks: number; recipients: number; remaining: string; nextUnlock: number | null; lastEnd: number }[]
> {
  const now = await displayNow();
  const utxos = await vestingUtxos();
  const groups = new Map<string, { ticker: string; locks: number; who: Set<string>; remaining: bigint; next: number[]; lastEnd: number }>();
  for (const utxo of utxos) {
    if (!utxo.output.plutusData) continue;
    let datum;
    try {
      datum = decodeVestingDatum(utxo.output.plutusData);
    } catch {
      continue;
    }
    for (const asset of datum.vesting) {
      if (!asset.policyId) continue;
      const unit = asset.policyId + asset.assetName;
      const g = groups.get(asset.policyId) ?? { ticker: hexText(asset.assetName), locks: 0, who: new Set(), remaining: 0n, next: [], lastEnd: 0 };
      g.locks++;
      g.who.add(datum.beneficiary.hash);
      g.remaining += BigInt(utxo.output.amount.find((a) => a.unit === unit)?.quantity ?? "0");
      if (datum.endTime > now) g.next.push(datum.startTime > now ? datum.startTime : datum.endTime);
      g.lastEnd = Math.max(g.lastEnd, datum.endTime);
      groups.set(asset.policyId, g);
    }
  }
  return [...groups]
    .map(([policyId, g]) => ({
      policyId,
      ticker: g.ticker,
      locks: g.locks,
      recipients: g.who.size,
      remaining: g.remaining.toString(),
      nextUnlock: g.next.length ? Math.min(...g.next) : null,
      lastEnd: g.lastEnd,
    }))
    .sort((a, b) => b.lastEnd - a.lastEnd);
}

/** Locks where `keyHash` is the recipient or the locker, for the wallet dashboard. */
export async function locksOfKey(keyHash: string): Promise<{ incoming: LockRow[]; created: LockRow[]; now: number }> {
  const now = await displayNow();
  const utxos = await vestingUtxos();
  const incoming: LockRow[] = [];
  const created: LockRow[] = [];
  for (const utxo of utxos) {
    if (!utxo.output.plutusData) continue;
    let datum;
    try {
      datum = decodeVestingDatum(utxo.output.plutusData);
    } catch {
      continue;
    }
    const mine = datum.beneficiary.hash === keyHash;
    const made = datum.locker.hash === keyHash;
    if (!mine && !made) continue;
    const asset = datum.vesting.find((a) => a.policyId);
    if (!asset) continue;
    const unit = asset.policyId + asset.assetName;
    const remaining = BigInt(utxo.output.amount.find((a) => a.unit === unit)?.quantity ?? "0");
    const vested = vestedAt(asset.total, datum.startTime, datum.endTime, now);
    const released = asset.total - remaining;
    const record = await lockRecordOf(utxo.input.txHash);
    const launch = !record && (await tryGet(`txs/${utxo.input.txHash}/metadata`))?.some?.(
      (r: { label: string }) => String(r.label) === String(LAUNCH_METADATA_LABEL),
    );
    const row: LockRow = {
      txHash: utxo.input.txHash,
      outputIndex: utxo.input.outputIndex,
      unit,
      ticker: hexText(asset.assetName),
      kind: launch ? "launch" : (record?.kind ?? "lock"),
      name: launch ? "Launch allocation" : record?.name || "",
      beneficiary: datum.beneficiary.hash,
      locker: datum.locker.hash,
      total: asset.total.toString(),
      remaining: remaining.toString(),
      startTime: datum.startTime,
      endTime: datum.endTime,
      recoveryTime: datum.recoveryTime,
      vested: vested.toString(),
      claimable: (vested > released ? vested - released : 0n).toString(),
    };
    if (mine) incoming.push(row);
    if (made) created.push(row);
  }
  const byEnd = (a: LockRow, b: LockRow) => a.endTime - b.endTime;
  return { incoming: incoming.sort(byEnd), created: created.sort(byEnd), now };
}
