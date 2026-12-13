import { TxBuilder } from "@meshsdk/core";

import {
  buildClaim,
  buildLaunch,
  fetchLocks,
  hasBlueprint,
  launchCompiledCode,
  paymentKeyHash,
  redeemHash,
  registerRedeemParts,
} from "./contract.js";
import {
  createContextFromEnv,
  createWalletFromEnv,
  deploymentFile,
  loadDeployment,
  loadEnv,
  resolveNetwork,
  saveDeployment,
  topupOnDevnet,
  waitForTx,
  waitUntil,
} from "./node.js";
import { DAY_MS } from "./schedule.js";
import { chainTime, launchSettings } from "./settings.js";

// Command line for the Settings instance and for launches, used by `just` and
// by the preprod deploy script. It submits real transactions with the wallet
// in MNEMONIC (a throwaway wallet: keep it in the gitignored .env.local).
//
//   npx tsx src/cli.ts                               # status
//   npx tsx src/cli.ts settings-init [feeAda] [delayMs]
//   npx tsx src/cli.ts set-fee <ada>                 # propose + apply
//   npx tsx src/cli.ts launch <ticker> <supply> <teamBps> <cliffMinutes> <vestMinutes>
//   npx tsx src/cli.ts claim <policyId+assetName>
//   npx tsx src/cli.ts register-redeem              # once per network, 2 ada deposit

const ADA = 1_000_000n;
const MINUTE_MS = 60_000;

function requireEnv() {
  if (!hasBlueprint()) {
    throw new Error("No blueprint bundled. Build on-chain first: just -f ../on-chain/Justfile build");
  }
  const env = loadEnv();
  if (!env.ok) {
    throw new Error(`Missing configuration: ${env.missing.join(", ")}. See .env.example.`);
  }
  return env.env;
}

async function connect() {
  const env = requireEnv();
  const deployment = loadDeployment();
  if (deployment === null) {
    throw new Error(
      `No Settings instance (${deploymentFile()} missing). Launch one first: ` +
        "npx tsx src/cli.ts settings-init",
    );
  }
  const context = await createContextFromEnv({ env, deployment });
  return { env, ...context };
}

async function printStatus(): Promise<void> {
  if (!hasBlueprint()) {
    console.log("No blueprint bundled. Build the on-chain component first.");
    return;
  }
  console.log(`launch_token policy: ${launchCompiledCode().length} hex chars (unparameterised)`);
  const env = loadEnv();
  if (!env.ok) {
    console.log("To submit transactions, set (see .env.example):");
    for (const key of env.missing) console.log(`  - ${key}`);
    return;
  }
  const deployment = loadDeployment();
  if (deployment === null) {
    console.log("No Settings instance yet: npx tsx src/cli.ts settings-init");
    return;
  }
  const { settings } = await createContextFromEnv({ env: env.env, deployment });
  const state = await settings.read();
  console.log(`Settings ${settings.ref.policyId}`);
  console.log(`  launch fee: ${state.fee.launchFee} lovelace to key ${state.fee.feeKeyHash}`);
  if (state.pending) {
    console.log(
      `  pending: ${state.pending.fee.launchFee} lovelace after ${new Date(state.pending.applyAfter).toISOString()}`,
    );
  }
}

async function settingsInit(feeAda: bigint, applyDelay: number): Promise<void> {
  const env = requireEnv();
  const { wallet, provider } = await createWalletFromEnv(env);
  const address = await wallet.getChangeAddress();
  if (await topupOnDevnet(provider, address, "10000")) {
    console.log("Funded the wallet from the devnet faucet.");
  }
  const { built, deployment } = await launchSettings({
    provider,
    wallet,
    network: await resolveNetwork(env, provider),
    applyDelay,
    launchFee: feeAda * ADA,
  });
  await built.sign();
  await built.submit();
  await waitForTx(provider, built.txHash, address);
  saveDeployment(deployment);
  console.log(`Settings launched with a ${feeAda} ADA launch fee.`);
  console.log(`  tx: ${built.txHash}`);
  console.log(`  saved to ${deploymentFile()}`);
}

async function setFee(feeAda: bigint): Promise<void> {
  const { settings, provider, wallet } = await connect();
  const address = await wallet.getChangeAddress();
  const state = await settings.read();
  const fee = { launchFee: feeAda * ADA, feeKeyHash: state.fee.feeKeyHash };
  if (state.fee.launchFee === fee.launchFee && state.pending === null) {
    console.log(`The fee is already ${feeAda} ADA.`);
    return;
  }
  let applyAfter: number;
  if (state.pending?.fee.launchFee === fee.launchFee) {
    applyAfter = state.pending.applyAfter;
  } else {
    const proposal = await settings.proposeFee(fee);
    await proposal.built.sign();
    await proposal.built.submit();
    await waitForTx(provider, proposal.built.txHash, address);
    console.log(`Proposed a ${feeAda} ADA fee: ${proposal.built.txHash}`);
    applyAfter = proposal.applyAfter;
  }
  console.log(`Waiting until ${new Date(applyAfter).toISOString()} to apply it…`);
  await waitUntil(provider, applyAfter);
  const apply = await settings.apply();
  await apply.sign();
  await apply.submit();
  await waitForTx(provider, apply.txHash, address);
  console.log(`Applied: ${apply.txHash}`);
}

/**
 * Launch a token whose team allocation (to this wallet's own key, for a demo)
 * vests after `cliffMinutes` over `vestMinutes`, plus a 5 % advisor allocation
 * on a schedule twice as long.
 */
export async function launch(
  ticker: string,
  supply: bigint,
  teamBps: number,
  cliffMinutes: number,
  vestMinutes: number,
): Promise<{ policyId: string; unit: string; txHash: string }> {
  const { settings, provider, wallet, network, env } = await connect();
  const address = await wallet.getChangeAddress();
  await topupOnDevnet(provider, address, "10000");
  const { utxo, state } = await settings.fetch();
  const me = paymentKeyHash(address);
  const { built, policyId, unit } = await buildLaunch({
    builder: new TxBuilder({ network, provider }),
    payer: wallet,
    ticker,
    supply,
    specs: [
      {
        label: "Team",
        beneficiary: me,
        bps: teamBps,
        cliffMs: cliffMinutes * MINUTE_MS,
        durationMs: vestMinutes * MINUTE_MS,
      },
      {
        label: "Advisors",
        beneficiary: me,
        bps: 500,
        cliffMs: 2 * cliffMinutes * MINUTE_MS,
        durationMs: 2 * vestMinutes * MINUTE_MS,
      },
    ],
    settings: { utxo, ref: settings.ref, fee: state.fee },
    now: await chainTime(provider),
    networkId: env.networkId,
    recoveryGraceMs: 30 * DAY_MS,
    // A devnet forecasts only a few minutes of slots: keep the window short.
    ttlMs: env.provider.kind === "yaci" ? 60_000 : undefined,
  });
  await built.sign();
  await built.submit();
  await waitForTx(provider, built.txHash, address);
  console.log(`Launched ${ticker}: policy ${policyId}`);
  console.log(`  tx: ${built.txHash}`);
  return { policyId, unit, txHash: built.txHash };
}

async function claim(unit: string): Promise<void> {
  const { provider, wallet, network, env } = await connect();
  const me = paymentKeyHash(await wallet.getChangeAddress());
  const now = await chainTime(provider);
  const locks = (await fetchLocks(provider, unit, env.networkId)).filter(
    (l) => l.datum.beneficiary.hash === me && now > l.datum.startTime,
  );
  if (locks.length === 0) {
    console.log("Nothing vested yet for this wallet.");
    return;
  }
  const builder = new TxBuilder({ network, provider });
  for (const lock of locks) {
    const built = await buildClaim({ builder, payer: wallet, lock, now });
    await built.sign();
    await built.submit();
    await waitForTx(provider, built.txHash);
    console.log(`Claimed from ${lock.utxo.input.txHash}#${lock.utxo.input.outputIndex}: ${built.txHash}`);
  }
}

/**
 * Register the tranche redeem script's stake credential. Needed once per
 * network before any tranche token can be redeemed (the redeem script runs as
 * a zero withdrawal). Pays the ledger's stake deposit, which stays locked:
 * the script never allows unregistering.
 */
async function registerRedeem(): Promise<void> {
  const { provider, wallet, network } = await connect();
  const builder = new TxBuilder({ network, provider });
  const built = await builder.build(registerRedeemParts(), { payer: wallet });
  await built.sign();
  await built.submit();
  await waitForTx(provider, built.txHash);
  console.log(`Registered the redeem script ${redeemHash()}: ${built.txHash}`);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case undefined:
    case "status":
      await printStatus();
      break;
    case "settings-init": {
      const fee = BigInt(args[0] ?? "100");
      const delay = Number(args[1] ?? "0");
      if (fee < 1n || !Number.isSafeInteger(delay) || delay < 0) {
        throw new Error("usage: settings-init [feeAda >= 1] [applyDelayMs]");
      }
      await settingsInit(fee, delay);
      break;
    }
    case "set-fee":
      if (args[0] === undefined || BigInt(args[0]) < 1n) throw new Error("usage: set-fee <ada >= 1>");
      await setFee(BigInt(args[0]));
      break;
    case "launch": {
      const [ticker, supply, bps, cliff, vest] = args;
      if (!ticker || !supply || !bps || !cliff || !vest) {
        throw new Error("usage: launch <ticker> <supply> <teamBps> <cliffMinutes> <vestMinutes>");
      }
      await launch(ticker, BigInt(supply), Number(bps), Number(cliff), Number(vest));
      break;
    }
    case "claim":
      if (!args[0]) throw new Error("usage: claim <policyId+assetName>");
      await claim(args[0]);
      break;
    case "register-redeem":
      await registerRedeem();
      break;
    default:
      throw new Error(`Unknown command "${command}". Use: status | settings-init | set-fee | launch | claim | register-redeem`);
  }
}

// Run only as a script, not when imported (the deploy script imports `launch`).
if (process.argv[1]?.endsWith("cli.ts")) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

