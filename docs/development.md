# Development

Requirements: [just](https://github.com/casey/just), Node 22+, [Aiken](https://aiken-lang.org) v1.1.x, and for the end-to-end tests [Yaci DevKit](https://github.com/bloxbean/yaci-devkit) (`npm i -g @bloxbean/yaci-devkit`) with Docker.

```bash
just build       # Aiken validators and blueprint, then the off-chain library
just test        # Aiken tests, off-chain unit tests, and the devnet end-to-end suite
```

## Frontend against preprod

```bash
cp app/.env.example app/.env.local
just frontend                         # http://localhost:3000
```

With nothing set, the app reads preprod through [Koios](https://koios.rest)'s free public tier, which needs no key. To use your own provider key, set `KOIOS_API_KEY` (a Koios key) or `BLOCKFROST_PROJECT_ID` (a Blockfrost preprod project id) in `app/.env.local`. Keys stay on the server; the browser only asks the connected wallet to sign.

Connect a CIP-30 wallet (Lace, Eternl, VESPR, Yoroi, Typhon, Begin, NuFi or GeroWallet) set to preprod, with test ADA from the [preprod faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).

## Deploying the contracts

Deployment signs with the wallet set in `off-chain/.env.local`. Use one dedicated to preprod:

```
MNEMONIC="word1 word2 ... word24"
```

then `just deploy`. It launches the Settings instance (100 ADA launch fee) and two demo tokens, and writes the contract table in the README, `deployments/preprod.json` and `app/src/config/deployments.json`. It reads the chain through Koios unless `KOIOS_API_KEY`, `BLOCKFROST_PROJECT_ID` or `DEMETER_API_KEY` is set. On a network where the redeem script is not registered yet, also run `npx tsx src/cli.ts register-redeem` once from `off-chain/`.

## Repository

```
on-chain/      Aiken: launch_token policy (validators/launch.ak), tranche_redeem script
               (validators/redeem.ak), Settings datum type, tests
off-chain/     TypeScript (MeshJS 2): lock, vesting, airdrop, launch, claim and cancel builders,
               schedule maths, Koios provider, CLI, deploy script, unit and devnet tests
app/           Next.js 16: landing, dashboard, lock/vesting/airdrop/mint forms, token
               dashboard, claim portal; server-side transaction building
devnet/        Yaci DevKit setup used by the end-to-end tests
blueprint/     CIP-57 blueprint (plutus.json)
deployments/   Where the preprod deployment lives
docs/          How it works, contract rules, development
```

## What we reused and what we wrote

- **Reused, unmodified:** the ContractsLibrary linear vesting and Settings validators ([contracts-library](https://github.com/input-output-hk/contracts-library) v0.2.0, and its MeshJS bindings `@contracts-library/meshjs` 0.2.0); the cardano-init scaffold (Justfiles, devnet wiring).
- **Ours:** the `launch_token` minting policy and the `tranche_redeem` script with their tests, the Settings datum for the launch fee, all transaction builders (locks, vesting, airdrops, launches, claims), the terms-in-metadata scheme and policy id verification, the lock records, the Koios provider, the tests, and the web app.
- **Design:** the web app follows the author's own [Punnet](https://github.com/fozagtx/punnet). Its hero panels and product cards are modelled on [VengeanceUI](https://github.com/Ashutoshx7/VengeanceUI) (MIT).

## Tests

- **Aiken (69):** an honest launch passes; each rule above fails on its own (missing seed, wrong supply, extra asset, fee missing, short or to the wrong key, no or late validity bound, missing lock, wrong datum, wrong amount, extra token in a lock, one output reused for two allocations, bad schedules, over-allocation, minting during burn, …). For tranche tokens: redeeming without the exact burn, with another day's token or into the wrong place fails, and one burn cannot cover two locks.
- **Off-chain unit (46):** schedule maths, badge rule, policy id stability, metadata round trip, datum decoding, Settings fee encoding; lock schedules (a date lock releases nothing before its date and everything at it; cliff then linear), lock validation, datums, batching, lock records and recipient CSV parsing; the Koios translation of each indexer lookup.
- **Devnet end to end:** Settings launch; a launch without the fee is rejected; honest launch; early, mid-schedule, wrong-beneficiary and tampered-datum withdrawals rejected by the node; partial and full claims; recovery rejected before its time and for anyone but the locker, then accepted; and locks on an existing token: one transaction locks a date lock and a vesting schedule for a recipient, each with its exact datum and the 7415 record (policy and asset name stored separately, so every metadata string fits in 64 bytes), an early withdrawal is rejected, and after the unlock date the recipient claims it in full.
