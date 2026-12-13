// `just deploy`: put Tranchflow on preprod and record where it lives.
//
//   1. Launch the Settings instance with a 100 ADA launch fee, unless
//      settings.preprod.json already names one.
//   2. Submit two example launches: one whose seed backers can sell before
//      the unlock (tranche tokens), and one with plain team and treasury vesting.
//   3. Write the Settings, vesting and launch addresses and policy ids to
//      deployments/preprod.json, into the README table between the
//      DEPLOYMENTS markers, and the Settings deployment into the app config.
//
// Needs BLOCKFROST_PROJECT_ID and MNEMONIC (a throwaway preprod wallet with
// test ADA) in off-chain/.env.local, which is gitignored.

import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

import { TxBuilder } from "@meshsdk/core";
import { vestingScriptAddress } from "@contracts-library/meshjs";

import { buildLaunch, paymentKeyHash, policyIdOf, vestingHash } from "./contract.js";
import {
  createContextFromEnv,
  createWalletFromEnv,
  deploymentFile,
  loadDeployment,
  loadEnv,
  resolveNetwork,
  saveDeployment,
  waitForTx,
} from "./node.js";
import { type AllocationSpec, DAY_MS } from "./schedule.js";
import { chainTime, launchSettings, settingsRefFor } from "./settings.js";

const NETWORK = "preprod";
const LAUNCH_FEE = 100_000_000n;
const ROOT = resolve(import.meta.dirname, "..", "..");

// Deploy to preprod even when a local devnet's details sit in ../.env.
process.env.CARDANO_NETWORK = NETWORK;
process.env.INDEXER_URL = "";

type DemoLaunch = { name: string; ticker: string; supply: bigint; specs: (me: string) => AllocationSpec[] };

const DEMOS: DemoLaunch[] = [
  {
    name: "Team vesting, backers can sell early",
    ticker: "ALDER",
    supply: 1_000_000_000n,
    specs: (me) => [
      { label: "Team", beneficiary: me, bps: 2000, cliffMs: 365 * DAY_MS, durationMs: 730 * DAY_MS, team: true },
      { label: "Seed backers", beneficiary: me, bps: 2000, cliffMs: 180 * DAY_MS, durationMs: 180 * DAY_MS, tradable: true },
      { label: "Ecosystem fund", beneficiary: me, bps: 1500, cliffMs: 180 * DAY_MS, durationMs: 730 * DAY_MS },
    ],
  },
  {
    name: "Team and treasury vesting",
    ticker: "KESTREL",
    supply: 250_000_000n,
    specs: (me) => [
      { label: "Team", beneficiary: me, bps: 2500, cliffMs: 365 * DAY_MS, durationMs: 1095 * DAY_MS, team: true },
      { label: "Treasury", beneficiary: me, bps: 3000, cliffMs: 180 * DAY_MS, durationMs: 730 * DAY_MS },
    ],
  },
];

async function main(): Promise<void> {
  const loaded = loadEnv();
  if (!loaded.ok) throw new Error(`Missing: ${loaded.missing.join(", ")}. Put them in off-chain/.env.local.`);
  const env = loaded.env;
  if (env.provider.kind === "yaci") throw new Error("Refusing to deploy: INDEXER_URL points at a devnet");

  // 1. Settings
  if (loadDeployment() === null) {
    const { wallet, provider } = await createWalletFromEnv(env);
    const { built, deployment } = await launchSettings({
      provider,
      wallet,
      network: await resolveNetwork(env, provider),
      applyDelay: 0,
      launchFee: LAUNCH_FEE,
    });
    await built.sign();
    await built.submit();
    console.log(`Settings launch submitted: ${built.txHash}`);
    await waitForTx(provider, built.txHash, await wallet.getChangeAddress(), 600_000);
    saveDeployment(deployment);
    console.log(`Settings saved to ${deploymentFile()}`);
  } else {
    console.log(`Using the Settings instance in ${deploymentFile()}`);
  }
  const deployment = loadDeployment()!;
  const { settings, wallet, provider, network } = await createContextFromEnv({ env, deployment });
  const ref = settingsRefFor(deployment, env.networkId);
  const me = paymentKeyHash(await wallet.getChangeAddress());

  // 2. Demo launches
  const launches: { name: string; ticker: string; policyId: string; txHash: string }[] = [];
  for (const demo of DEMOS) {
    const { utxo, state } = await settings.fetch();
    const { built, policyId, terms } = await buildLaunch({
      builder: new TxBuilder({ network, provider }),
      payer: wallet,
      ticker: demo.ticker,
      supply: demo.supply,
      specs: demo.specs(me),
      settings: { utxo, ref, fee: state.fee },
      now: await chainTime(provider),
      networkId: env.networkId,
    });
    if (policyIdOf(terms) !== policyId) throw new Error("Policy id mismatch");
    await built.sign();
    await built.submit();
    console.log(`${demo.name}: $${demo.ticker} policy ${policyId}, tx ${built.txHash}`);
    await waitForTx(provider, built.txHash, await wallet.getChangeAddress(), 600_000);
    launches.push({ name: demo.name, ticker: demo.ticker, policyId, txHash: built.txHash });
  }

  // 3. Record
  const record = {
    network: NETWORK,
    deployedAt: new Date().toISOString(),
    settings: { policyId: ref.policyId, address: ref.address, tokenName: ref.tokenName, deployment },
    vesting: { scriptHash: vestingHash(), address: vestingScriptAddress(env.networkId) },
    launches,
  };
  mkdirSync(resolve(ROOT, "deployments"), { recursive: true });
  writeFileSync(resolve(ROOT, "deployments", `${NETWORK}.json`), `${JSON.stringify(record, null, 2)}\n`);

  const appConfig = resolve(ROOT, "app", "src", "config", "deployments.json");
  const config = existsSync(appConfig) ? JSON.parse(readFileSync(appConfig, "utf-8")) : {};
  config[NETWORK] = deployment;
  writeFileSync(appConfig, `${JSON.stringify(config, null, 2)}\n`);

  const explorer = "https://preprod.cexplorer.io";
  const rows = [
    "| What | Id | Address |",
    "| --- | --- | --- |",
    `| Settings (contracts-library, typed) | policy \`${ref.policyId}\` | [\`${ref.address}\`](${explorer}/address/${ref.address}) |`,
    `| Linear vesting (contracts-library) | script hash \`${record.vesting.scriptHash}\` | [\`${record.vesting.address}\`](${explorer}/address/${record.vesting.address}) |`,
    ...launches.map(
      (l) =>
        `| \`launch_token\`: $${l.ticker}, ${l.name.toLowerCase()} | policy [\`${l.policyId}\`](${explorer}/policy/${l.policyId}) | launch tx [\`${l.txHash.slice(0, 16)}…\`](${explorer}/tx/${l.txHash}) |`,
    ),
  ].join("\n");
  const readmePath = resolve(ROOT, "README.md");
  const readme = readFileSync(readmePath, "utf-8");
  const start = "<!-- DEPLOYMENTS:START -->";
  const end = "<!-- DEPLOYMENTS:END -->";
  if (!readme.includes(start) || !readme.includes(end)) throw new Error("README has no DEPLOYMENTS markers");
  writeFileSync(
    readmePath,
    readme.slice(0, readme.indexOf(start) + start.length) +
      `\n${rows}\n\nDeployed ${record.deployedAt} on preprod.\n` +
      readme.slice(readme.indexOf(end)),
  );
  console.log("Wrote deployments/preprod.json, the README table and app/src/config/deployments.json.");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
